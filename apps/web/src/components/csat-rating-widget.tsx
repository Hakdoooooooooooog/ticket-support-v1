"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ticketsControllerSubmitCsat } from "../api/endpoints/tickets/tickets";
import { Button } from "@ui/button";
import { Textarea } from "@ui/textarea";
import { ExpandableText } from "@ui/expandable-text";
import { TEXT_LIMITS } from "@constants/limits.constants";
import { extractApiErrorMessage, formatTicketDate } from "@lib/helpers";
import { useState, type SubmitEvent } from "react";

interface CsatRatingWidgetProps {
  ticketId: string;
  creatorId?: string | null;
  creatorName?: string | null;
  currentUserId?: string;
  currentUserRole?: string;
  initialRating?: number | null;
  initialResponseRating?: number | null;
  initialCommunicationRating?: number | null;
  initialResolutionRating?: number | null;
  initialComment?: string | null;
  ratedAt?: string | null;
  onRated?: () => void;
}

const LOW_CSAT_MIN_COMMENT_LENGTH = 15;

const DIMENSION_LABELS: Array<{
  key: "responseRating" | "communicationRating" | "resolutionRating";
  label: string;
  hint: string;
}> = [
  {
    key: "responseRating",
    label: "Responsiveness",
    hint: "Speed of initial reply & follow-ups",
  },
  {
    key: "communicationRating",
    label: "Communication",
    hint: "Clarity & helpfulness of agent updates",
  },
  {
    key: "resolutionRating",
    label: "Resolution quality",
    hint: "Completeness of the final fix",
  },
];

const RATING_DESCRIPTIONS: Record<number, string> = {
  1: "1/5 · Very Dissatisfied",
  2: "2/5 · Dissatisfied",
  3: "3/5 · Neutral",
  4: "4/5 · Satisfied",
  5: "5/5 · Exceptional Resolution",
};

const RATING_COLORS: Record<number, string> = {
  1: "bg-rose-600 text-white border-rose-500 shadow-rose-900/40",
  2: "bg-orange-600 text-white border-orange-500 shadow-orange-900/40",
  3: "bg-amber-500 text-spruce-950 border-amber-400 shadow-amber-900/40 font-bold",
  4: "bg-sky-600 text-white border-sky-500 shadow-sky-900/40 font-bold",
  5: "bg-emerald-600 text-white border-emerald-500 shadow-emerald-900/40 font-bold",
};

export function CsatRatingWidget({
  ticketId,
  creatorId,
  creatorName,
  currentUserId,
  currentUserRole,
  initialRating,
  initialResponseRating,
  initialCommunicationRating,
  initialResolutionRating,
  initialComment,
  ratedAt,
  onRated,
}: CsatRatingWidgetProps) {
  const queryClient = useQueryClient();
  const [rating, setRating] = useState<number>(initialRating || 0);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [responseRating, setResponseRating] = useState<number | undefined>(
    initialResponseRating ?? undefined,
  );
  const [communicationRating, setCommunicationRating] = useState<
    number | undefined
  >(initialCommunicationRating ?? undefined);
  const [resolutionRating, setResolutionRating] = useState<number | undefined>(
    initialResolutionRating ?? undefined,
  );
  const [comment, setComment] = useState<string>(initialComment || "");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Security & Authorization Guard:
  // Only the original customer who reported the ticket may submit CSAT ratings.
  // Support engineers and administrators must never be able to rate tickets they worked on.
  const isTicketReporter =
    currentUserRole === "CUSTOMER" &&
    Boolean(currentUserId) &&
    Boolean(creatorId) &&
    currentUserId === creatorId;

  const csatMutation = useMutation({
    mutationFn: async (payload: {
      rating: number;
      responseRating?: number;
      communicationRating?: number;
      resolutionRating?: number;
      comment?: string;
    }) => {
      const res = (await ticketsControllerSubmitCsat(
        ticketId,
        payload as any,
      )) as any;
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tickets"] });
      queryClient.invalidateQueries({ queryKey: ["reports-summary"] });
      setErrorMessage(null);
      if (onRated) {
        onRated();
      }
    },
    onError: (err) => {
      setErrorMessage(
        extractApiErrorMessage(err, "Failed to submit satisfaction feedback"),
      );
    },
  });

  const handleSubmit = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!isTicketReporter) {
      setErrorMessage(
        "Only the customer who reported this ticket can submit satisfaction feedback.",
      );
      return;
    }
    if (rating < 1 || rating > 5) {
      setErrorMessage("Please select an overall rating between 1 and 5");
      return;
    }
    const trimmedComment = comment.trim();
    if (rating <= 2 && trimmedComment.length < LOW_CSAT_MIN_COMMENT_LENGTH) {
      setErrorMessage(
        `Please share at least ${LOW_CSAT_MIN_COMMENT_LENGTH} characters explaining what could be improved for 1 or 2 star ratings.`,
      );
      return;
    }
    setErrorMessage(null);
    csatMutation.mutate({
      rating,
      ...(responseRating ? { responseRating } : {}),
      ...(communicationRating ? { communicationRating } : {}),
      ...(resolutionRating ? { resolutionRating } : {}),
      comment: trimmedComment || undefined,
    });
  };

  const activeStar = hoverRating || rating;

  // Case 1: Non-reporter viewing a ticket that has not been rated yet
  if (!isTicketReporter && !initialRating) {
    return (
      <div className="p-3.5 rounded-lg border border-spruce-200 dark:border-spruce-700/60 bg-spruce-50/80 dark:bg-spruce-900/50 text-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700/60">
            CSAT pending
          </span>
          <span className="text-spruce-600 dark:text-spruce-300 text-xs">
            {currentUserRole === "AGENT" || currentUserRole === "ADMIN"
              ? "Waiting for the customer's feedback."
              : `Waiting for feedback from ${creatorName || "the requester"}.`}
          </span>
        </div>
        <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-spruce-200 dark:bg-spruce-800 text-spruce-800 dark:text-spruce-200 whitespace-nowrap">
          Customer only
        </span>
      </div>
    );
  }

  // Case 2: Feedback already recorded (immutable summary)
  if (initialRating) {
    const dimensionSummary = [
      { label: "Responsiveness", value: initialResponseRating },
      { label: "Communication", value: initialCommunicationRating },
      { label: "Resolution quality", value: initialResolutionRating },
    ].filter((d): d is { label: string; value: number } => typeof d.value === "number" && d.value > 0);

    return (
      <div className="p-3.5 rounded-lg border border-amber-200 dark:border-amber-700/50 bg-amber-50/60 dark:bg-amber-950/30 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-amber-900 dark:text-amber-200 bg-amber-100 dark:bg-amber-950/70 px-2 py-0.5 rounded border border-amber-300 dark:border-amber-700/60">
              CSAT score {initialRating}.0 / 5.0
            </span>
            <span className="text-xs font-semibold text-spruce-800 dark:text-spruce-200">
              {RATING_DESCRIPTIONS[initialRating] || `${initialRating}/5`}
            </span>
          </div>
          <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-spruce-100 dark:bg-spruce-800 text-spruce-700 dark:text-spruce-300">
            Finalized
          </span>
        </div>

        {dimensionSummary.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-0.5">
            {dimensionSummary.map((dim) => (
              <div
                key={dim.label}
                className="flex items-center justify-between px-2.5 py-1.5 rounded-md bg-white/80 dark:bg-spruce-900/60 border border-amber-200/70 dark:border-spruce-800 text-[11px]"
              >
                <span className="text-spruce-600 dark:text-spruce-300">
                  {dim.label}
                </span>
                <span className="font-bold text-spruce-950 dark:text-white tabular-nums">
                  {dim.value}/5
                </span>
              </div>
            ))}
          </div>
        )}

        {initialComment && (
          <div className="bg-white dark:bg-spruce-900/60 p-2.5 rounded border border-amber-200/80 dark:border-spruce-800">
            <ExpandableText
              text={`“${initialComment}”`}
              maxChars={180}
              maxLines={3}
              className="text-xs text-spruce-900 dark:text-spruce-100 italic"
            />
          </div>
        )}

        {ratedAt && (
          <div className="text-[10px] text-spruce-500 dark:text-spruce-400">
            Feedback recorded on {formatTicketDate(ratedAt)}
          </div>
        )}
      </div>
    );
  }

  const dimensionStateMap = {
    responseRating: { value: responseRating, setter: setResponseRating },
    communicationRating: {
      value: communicationRating,
      setter: setCommunicationRating,
    },
    resolutionRating: { value: resolutionRating, setter: setResolutionRating },
  };
  const isLowRating = rating > 0 && rating <= 2;

  return (
    <div className="p-4 rounded-xl border border-spruce-200 dark:border-spruce-700/60 bg-white dark:bg-spruce-900/90 shadow-xs space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div className="text-[10px] font-bold text-spruce-600 dark:text-spruce-300">
            Quick feedback
          </div>
          <h4 className="text-sm font-bold text-spruce-950 dark:text-white">
            How did we handle this request?
          </h4>
          <p className="text-xs text-spruce-600 dark:text-spruce-300/90">
            Rate overall satisfaction and optionally score interaction details below.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        {/* Numbered Score Selection Row */}
        <div className="flex flex-wrap items-center gap-3">
          <div
            className="flex items-center gap-1.5"
            onMouseLeave={() => setHoverRating(0)}
          >
            {[1, 2, 3, 4, 5].map((num) => {
              const isSelectedOrHovered =
                num === activeStar || (!hoverRating && num === rating);
              return (
                <button
                  key={num}
                  type="button"
                  aria-label={`Score ${num}`}
                  onClick={() => setRating(num)}
                  onMouseEnter={() => setHoverRating(num)}
                  className={`h-9 w-9 rounded-lg border text-sm font-extrabold transition-all duration-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce-400 cursor-pointer ${
                    isSelectedOrHovered
                      ? `${RATING_COLORS[num]} scale-105 shadow-md`
                      : "border-spruce-300 dark:border-spruce-700 bg-spruce-50 dark:bg-spruce-950/80 text-spruce-700 dark:text-spruce-400 hover:border-spruce-400 dark:hover:border-spruce-500 hover:text-spruce-950 dark:hover:text-white"
                  }`}
                >
                  {num}
                </button>
              );
            })}
          </div>

          <span className="text-xs font-semibold text-spruce-800 dark:text-spruce-200">
            {activeStar > 0
              ? RATING_DESCRIPTIONS[activeStar]
              : "Select overall rating (1 to 5)"}
          </span>
        </div>

        {/* Multi-dimensional Agent Interaction Sub-scores */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
          {DIMENSION_LABELS.map((dim) => {
            const currentVal = dimensionStateMap[dim.key].value;
            const setter = dimensionStateMap[dim.key].setter;
            return (
              <div
                key={dim.key}
                className="p-2.5 rounded-lg border border-spruce-200/90 dark:border-spruce-800 bg-spruce-50/60 dark:bg-spruce-950/40 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-semibold text-spruce-900 dark:text-spruce-100">
                    {dim.label}
                  </span>
                  <span className="text-[10px] text-spruce-500 dark:text-spruce-400 tabular-nums">
                    {currentVal ? `${currentVal}/5` : "Optional"}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((num) => {
                    const selected = currentVal === num;
                    return (
                      <button
                        key={num}
                        type="button"
                        aria-label={`${dim.label} ${num} out of 5`}
                        title={dim.hint}
                        onClick={() =>
                          setter((prev) => (prev === num ? undefined : num))
                        }
                        className={`h-6 flex-1 rounded border text-[11px] font-bold transition-colors cursor-pointer ${
                          selected
                            ? "bg-spruce-800 dark:bg-spruce-200 text-white dark:text-spruce-950 border-spruce-800 dark:border-spruce-200"
                            : "bg-white dark:bg-spruce-900 border-spruce-200 dark:border-spruce-700 text-spruce-600 dark:text-spruce-300 hover:border-spruce-400"
                        }`}
                      >
                        {num}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Comment Input (Required >= 15 chars on 1-2 star ratings) */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <label className="font-medium text-spruce-700 dark:text-spruce-300">
              {isLowRating
                ? `What went wrong? (min ${LOW_CSAT_MIN_COMMENT_LENGTH} characters required)`
                : "Written feedback (optional)"}
            </label>
            {isLowRating && (
              <span className="text-amber-700 dark:text-amber-300 font-medium tabular-nums">
                {comment.trim().length}/{LOW_CSAT_MIN_COMMENT_LENGTH} chars
              </span>
            )}
          </div>
          <Textarea
            value={comment}
            maxLength={TEXT_LIMITS.CSAT_COMMENT_MAX}
            onChange={(e) => setComment(e.target.value)}
            placeholder={
              isLowRating
                ? "Please tell us what could be improved so our team can coach and follow up..."
                : "Tell us what went well or what could be improved... (optional)"
            }
            rows={2}
            className="min-h-14 rounded-md border border-spruce-300 dark:border-spruce-700 bg-white dark:bg-spruce-950/90 px-3 py-2 text-xs text-spruce-950 dark:text-spruce-100 placeholder:text-spruce-400 focus-visible:ring-1 focus-visible:ring-spruce-500 dark:focus-visible:ring-spruce-400"
          />
        </div>

        {errorMessage && (
          <div className="text-xs text-red-500 font-medium">{errorMessage}</div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            type="submit"
            size="sm"
            disabled={rating === 0 || csatMutation.isPending}
            className="h-8 px-4 text-xs font-semibold"
          >
            {csatMutation.isPending ? "Sending..." : "Send feedback"}
          </Button>
        </div>
      </form>
    </div>
  );
}

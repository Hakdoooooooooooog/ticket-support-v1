"use client";

import {
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalTitle,
  ModalDescription,
  ModalBody,
  ModalFooter,
} from "@/components/ui/modal";
import { Button } from "@ui/button";
import { Input } from "@ui/input";
import { Label } from "@ui/label";
import { Textarea } from "@ui/textarea";
import { TEXT_LIMITS } from "@constants/limits.constants";
import {
  CannedResponseTemplate,
  interpolateCannedResponse,
} from "@lib/helpers";
import { useState, useEffect, useRef, useMemo, type SubmitEvent } from "react";
import { Sparkles, Eye, X } from "lucide-react";

export interface CannedResponseModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingTemplate?: CannedResponseTemplate | null;
  onSave: (payload: { category: string; label: string; content: string }) => Promise<void> | void;
  isSaving?: boolean;
  currentStaffName?: string;
  error?: string | null;
}

const VARIABLE_PILLS = [
  { token: "{{customer_name}}", label: "Customer name", sample: "Sarah Connor" },
  { token: "{{ticket_id}}", label: "Ticket ID", sample: "#TK-482109" },
  { token: "{{ticket_title}}", label: "Ticket title", sample: "VPN connection failure" },
  { token: "{{agent_name}}", label: "Staff name", sample: "Alex Mercer" },
];

const PRESET_CATEGORIES = [
  "Troubleshooting",
  "Information request",
  "Status & escalation",
  "Resolution",
];

export function CannedResponseModal({
  isOpen,
  onClose,
  editingTemplate,
  onSave,
  isSaving = false,
  currentStaffName = "IT Support",
  error,
}: CannedResponseModalProps) {
  const [category, setCategory] = useState("Troubleshooting");
  const [label, setLabel] = useState("");
  const [content, setContent] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editingTemplate) {
      setCategory(editingTemplate.category || "Troubleshooting");
      setLabel(editingTemplate.label || "");
      setContent(editingTemplate.content || "");
    } else {
      setCategory("Troubleshooting");
      setLabel("");
      setContent("");
    }
  }, [editingTemplate, isOpen]);

  const insertVariable = (token: string) => {
    const el = textareaRef.current;
    if (!el) {
      setContent((prev) => prev + token);
      return;
    }
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const next = content.slice(0, start) + token + content.slice(end);
    setContent(next);
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    }, 0);
  };

  const livePreview = useMemo(() => {
    return interpolateCannedResponse(content, {
      customerName: "Sarah Connor",
      ticketId: "482109",
      ticketTitle: "VPN connection failure",
      agentName: currentStaffName,
    });
  }, [content, currentStaffName]);

  const handleSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!label.trim() || !content.trim()) return;
    await onSave({
      category: category.trim(),
      label: label.trim(),
      content: content.trim(),
    });
  };

  if (!isOpen) return null;

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <ModalOverlay />
      <ModalContent className="max-w-2xl">
        <ModalHeader>
          <div className="flex items-center justify-between">
            <div className="space-y-1">
              <ModalTitle className="text-lg font-bold">
                {editingTemplate
                  ? "Edit canned response template"
                  : "Create new canned response template"}
              </ModalTitle>
              <ModalDescription className="text-xs text-spruce-600 dark:text-spruce-400">
                Templates allow support engineers to insert standardized replies with dynamic placeholders.
              </ModalDescription>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg text-spruce-500 hover:text-spruce-900 dark:text-spruce-400 dark:hover:text-white transition-colors"
            >
              <X className="size-5" />
            </button>
          </div>
        </ModalHeader>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          <ModalBody className="p-5 space-y-4 overflow-y-auto [overflow-y:overlay] max-h-[75vh]">
            {error && (
              <div className="p-3 text-xs rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300">
                {error}
              </div>
            )}

            {/* Row 1: Category & Preset Chips */}
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-spruce-900 dark:text-spruce-100">
                Category *
              </Label>
              <Input
                type="text"
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="e.g. Troubleshooting, Information request"
                className="text-xs h-9"
              />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {PRESET_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`text-[10px] px-2 py-0.5 rounded border transition-colors ${
                      category === cat
                        ? "bg-spruce-800 text-white dark:bg-spruce-200 dark:text-spruce-950 border-spruce-800 dark:border-spruce-200 font-semibold"
                        : "border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 text-spruce-700 dark:text-spruce-300 hover:bg-spruce-100 dark:hover:bg-spruce-800"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {/* Row 2: Menu label / title */}
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-spruce-900 dark:text-spruce-100">
                Short title / Menu label *
              </Label>
              <Input
                type="text"
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Hardware power cycle, Clear DNS cache"
                className="text-xs h-9"
              />
            </div>

            {/* Row 3: Variable token helper pills */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold text-spruce-900 dark:text-spruce-100">
                  Response template body *
                </Label>
                <span className="text-[11px] text-spruce-500">
                  Click a token to insert at cursor:
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5 pb-1">
                {VARIABLE_PILLS.map((v) => (
                  <button
                    key={v.token}
                    type="button"
                    onClick={() => insertVariable(v.token)}
                    title={`Inserts ${v.token} (e.g. ${v.sample})`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono bg-spruce-100 hover:bg-spruce-200 text-spruce-800 dark:bg-spruce-800 dark:hover:bg-spruce-700 dark:text-spruce-200 border border-spruce-300 dark:border-spruce-700 transition-colors"
                  >
                    <Sparkles className="size-2.5 text-spruce-500" />
                    <span>{v.token}</span>
                  </button>
                ))}
              </div>

              <Textarea
                ref={textareaRef}
                required
                rows={5}
                maxLength={TEXT_LIMITS.CANNED_RESPONSE_CONTENT_MAX}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Hello {{customer_name}}, thank you for reaching out regarding ticket #{{ticket_id}}..."
                className="text-xs font-mono leading-relaxed"
              />
            </div>

            {/* Row 4: Live Interpolation Preview */}
            <div className="space-y-1 pt-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-spruce-600 dark:text-spruce-400">
                <Eye className="size-3.5" />
                <span>Live customer preview</span>
              </div>
              <div className="p-3.5 rounded-lg border border-spruce-200/90 dark:border-spruce-800 bg-spruce-50/70 dark:bg-spruce-950/60 text-xs text-spruce-900 dark:text-spruce-100 whitespace-pre-wrap leading-relaxed shadow-2xs">
                {livePreview ? (
                  livePreview
                ) : (
                  <span className="text-spruce-400 italic">
                    Type template content above to see how customer and ticket variables interpolate in real time...
                  </span>
                )}
              </div>
            </div>
          </ModalBody>

          <ModalFooter className="p-4 border-t border-spruce-200 dark:border-spruce-800 flex items-center justify-end gap-2 bg-spruce-50/50 dark:bg-spruce-900/50">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              disabled={isSaving}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isSaving || !label.trim() || !content.trim()}
              className="text-xs"
            >
              {isSaving
                ? "Saving template..."
                : editingTemplate
                ? "Update template"
                : "Create template"}
            </Button>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  );
}

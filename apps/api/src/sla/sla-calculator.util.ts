export interface WorkingWindowConfig {
  weekday: number; // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  startMinute: number; // minutes from 00:00 (e.g. 480 = 08:00)
  endMinute: number; // minutes from 00:00 (e.g. 720 = 12:00)
}

export interface HolidayConfig {
  date: string; // YYYY-MM-DD
  name?: string;
}

export interface CalendarConfig {
  timezone?: string;
  workingWindows: WorkingWindowConfig[];
  holidays: HolidayConfig[];
}

export interface WorkingWindowStatus {
  isOpen: boolean;
  nextWindowStart: Date | null;
}

interface LocalTimeInfo {
  dateStr: string; // YYYY-MM-DD
  weekday: number; // 0-6
  minuteOfDay: number; // 0-1439
  secondOfMinute: number; // 0-59
  millisecond: number; // 0-999
}

function getLocalTimeInfo(date: Date, timezone: string): LocalTimeInfo {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(date);
  let year = '';
  let month = '';
  let day = '';
  let hour = 0;
  let minute = 0;
  let second = 0;

  for (const p of parts) {
    if (p.type === 'year') year = p.value;
    else if (p.type === 'month') month = p.value;
    else if (p.type === 'day') day = p.value;
    else if (p.type === 'hour') hour = parseInt(p.value, 10);
    else if (p.type === 'minute') minute = parseInt(p.value, 10);
    else if (p.type === 'second') second = parseInt(p.value, 10);
  }

  const dateStr = `${year}-${month}-${day}`;
  const localDateObj = new Date(`${dateStr}T00:00:00Z`);
  const weekday = localDateObj.getUTCDay();

  return {
    dateStr,
    weekday,
    minuteOfDay: hour * 60 + minute,
    secondOfMinute: second,
    millisecond: date.getMilliseconds(),
  };
}

/**
 * Checks whether a given timestamp is inside an active business window,
 * and if not, finds the opening timestamp of the next window.
 */
export function isWithinWorkingWindow(
  date: Date,
  calendar?: CalendarConfig,
  is24x7 = false,
): WorkingWindowStatus {
  if (is24x7 || !calendar || !calendar.workingWindows || calendar.workingWindows.length === 0) {
    return { isOpen: true, nextWindowStart: null };
  }

  const timezone = calendar.timezone || 'Asia/Manila';
  const holidaySet = new Set(calendar.holidays.map((h) => h.date));
  const windowsByWeekday = new Map<number, WorkingWindowConfig[]>();
  for (const win of calendar.workingWindows) {
    const list = windowsByWeekday.get(win.weekday) || [];
    list.push(win);
    windowsByWeekday.set(win.weekday, list);
  }
  for (const list of windowsByWeekday.values()) {
    list.sort((a, b) => a.startMinute - b.startMinute);
  }

  const initialInfo = getLocalTimeInfo(date, timezone);
  const isHoliday = holidaySet.has(initialInfo.dateStr);
  const dailyWindows = windowsByWeekday.get(initialInfo.weekday) || [];

  if (!isHoliday && dailyWindows.length > 0) {
    for (const win of dailyWindows) {
      if (initialInfo.minuteOfDay >= win.startMinute && initialInfo.minuteOfDay < win.endMinute) {
        return { isOpen: true, nextWindowStart: null };
      }
    }
  }

  let current = new Date(date);
  let maxLoops = 2000;
  while (maxLoops-- > 0) {
    const info = getLocalTimeInfo(current, timezone);

    if (holidaySet.has(info.dateStr)) {
      const msUntilMidnight =
        (24 * 60 - info.minuteOfDay) * 60 * 1000 -
        info.secondOfMinute * 1000 -
        info.millisecond;
      current = new Date(current.getTime() + msUntilMidnight);
      continue;
    }

    const todayWindows = windowsByWeekday.get(info.weekday) || [];
    if (todayWindows.length === 0) {
      const msUntilMidnight =
        (24 * 60 - info.minuteOfDay) * 60 * 1000 -
        info.secondOfMinute * 1000 -
        info.millisecond;
      current = new Date(current.getTime() + msUntilMidnight);
      continue;
    }

    let nextWin: WorkingWindowConfig | null = null;
    for (const win of todayWindows) {
      if (info.minuteOfDay < win.startMinute) {
        nextWin = win;
        break;
      }
    }

    if (nextWin) {
      const minutesToWait = nextWin.startMinute - info.minuteOfDay;
      const msToAdvance =
        minutesToWait * 60 * 1000 -
        info.secondOfMinute * 1000 -
        info.millisecond;
      return { isOpen: false, nextWindowStart: new Date(current.getTime() + msToAdvance) };
    }

    const msUntilMidnight =
      (24 * 60 - info.minuteOfDay) * 60 * 1000 -
      info.secondOfMinute * 1000 -
      info.millisecond;
    current = new Date(current.getTime() + msUntilMidnight);
  }

  return { isOpen: false, nextWindowStart: null };
}

/**
 * Calculates total elapsed working minutes between two dates.
 */
export function calculateElapsedWorkingMinutes(
  startDate: Date,
  endDate: Date,
  calendar?: CalendarConfig,
  is24x7 = false,
): number {
  if (endDate <= startDate) return 0;
  if (is24x7 || !calendar || !calendar.workingWindows || calendar.workingWindows.length === 0) {
    return Math.floor((endDate.getTime() - startDate.getTime()) / 60000);
  }

  const timezone = calendar.timezone || 'Asia/Manila';
  const holidaySet = new Set(calendar.holidays.map((h) => h.date));
  const windowsByWeekday = new Map<number, WorkingWindowConfig[]>();
  for (const win of calendar.workingWindows) {
    const list = windowsByWeekday.get(win.weekday) || [];
    list.push(win);
    windowsByWeekday.set(win.weekday, list);
  }
  for (const list of windowsByWeekday.values()) {
    list.sort((a, b) => a.startMinute - b.startMinute);
  }

  let current = new Date(startDate);
  let totalWorkingMinutes = 0;
  let maxLoops = 10000;

  while (current < endDate && maxLoops-- > 0) {
    const info = getLocalTimeInfo(current, timezone);

    if (holidaySet.has(info.dateStr)) {
      const msUntilMidnight =
        (24 * 60 - info.minuteOfDay) * 60 * 1000 -
        info.secondOfMinute * 1000 -
        info.millisecond;
      current = new Date(current.getTime() + msUntilMidnight);
      continue;
    }

    const dailyWindows = windowsByWeekday.get(info.weekday) || [];
    if (dailyWindows.length === 0) {
      const msUntilMidnight =
        (24 * 60 - info.minuteOfDay) * 60 * 1000 -
        info.secondOfMinute * 1000 -
        info.millisecond;
      current = new Date(current.getTime() + msUntilMidnight);
      continue;
    }

    let activeWindow: WorkingWindowConfig | null = null;
    let nextWindow: WorkingWindowConfig | null = null;
    for (const win of dailyWindows) {
      if (info.minuteOfDay >= win.startMinute && info.minuteOfDay < win.endMinute) {
        activeWindow = win;
        break;
      } else if (info.minuteOfDay < win.startMinute) {
        nextWindow = win;
        break;
      }
    }

    if (!activeWindow && nextWindow) {
      const minutesToWait = nextWindow.startMinute - info.minuteOfDay;
      const msToAdvance =
        minutesToWait * 60 * 1000 -
        info.secondOfMinute * 1000 -
        info.millisecond;
      current = new Date(current.getTime() + msToAdvance);
      continue;
    }

    if (!activeWindow && !nextWindow) {
      const msUntilMidnight =
        (24 * 60 - info.minuteOfDay) * 60 * 1000 -
        info.secondOfMinute * 1000 -
        info.millisecond;
      current = new Date(current.getTime() + msUntilMidnight);
      continue;
    }

    if (activeWindow) {
      const windowEndMinute = activeWindow.endMinute;
      const minutesLeftInWindow = windowEndMinute - info.minuteOfDay;
      const msToEndOfWindow =
        minutesLeftInWindow * 60 * 1000 -
        info.secondOfMinute * 1000 -
        info.millisecond;
      const windowEndDate = new Date(current.getTime() + msToEndOfWindow);

      if (endDate <= windowEndDate) {
        const minutes = Math.floor((endDate.getTime() - current.getTime()) / 60000);
        totalWorkingMinutes += Math.max(0, minutes);
        break;
      } else {
        totalWorkingMinutes += minutesLeftInWindow;
        current = windowEndDate;
      }
    }
  }

  return totalWorkingMinutes;
}

/**
 * Calculates a target SLA due date given a starting date, target minutes, and calendar config.
 */
export function calculateTargetDate(
  startDate: Date,
  targetMinutes: number,
  calendar?: CalendarConfig,
  is24x7 = false,
): Date {
  if (targetMinutes <= 0) {
    return new Date(startDate);
  }

  if (is24x7 || !calendar || !calendar.workingWindows || calendar.workingWindows.length === 0) {
    return new Date(startDate.getTime() + targetMinutes * 60 * 1000);
  }

  const timezone = calendar.timezone || 'Asia/Manila';
  const holidaySet = new Set(calendar.holidays.map((h) => h.date));

  const windowsByWeekday = new Map<number, WorkingWindowConfig[]>();
  for (const win of calendar.workingWindows) {
    const list = windowsByWeekday.get(win.weekday) || [];
    list.push(win);
    windowsByWeekday.set(win.weekday, list);
  }
  for (const list of windowsByWeekday.values()) {
    list.sort((a, b) => a.startMinute - b.startMinute);
  }

  let current = new Date(startDate);
  let remainingMinutes = targetMinutes;
  let maxSafetyLoops = 10000;

  while (remainingMinutes > 0 && maxSafetyLoops-- > 0) {
    const info = getLocalTimeInfo(current, timezone);

    if (holidaySet.has(info.dateStr)) {
      const msUntilMidnight =
        (24 * 60 - info.minuteOfDay) * 60 * 1000 -
        info.secondOfMinute * 1000 -
        info.millisecond;
      current = new Date(current.getTime() + msUntilMidnight);
      continue;
    }

    const dailyWindows = windowsByWeekday.get(info.weekday) || [];
    if (dailyWindows.length === 0) {
      const msUntilMidnight =
        (24 * 60 - info.minuteOfDay) * 60 * 1000 -
        info.secondOfMinute * 1000 -
        info.millisecond;
      current = new Date(current.getTime() + msUntilMidnight);
      continue;
    }

    let activeWindow: WorkingWindowConfig | null = null;
    let nextWindow: WorkingWindowConfig | null = null;

    for (const win of dailyWindows) {
      if (info.minuteOfDay >= win.startMinute && info.minuteOfDay < win.endMinute) {
        activeWindow = win;
        break;
      } else if (info.minuteOfDay < win.startMinute) {
        nextWindow = win;
        break;
      }
    }

    if (!activeWindow && nextWindow) {
      const minutesToWait = nextWindow.startMinute - info.minuteOfDay;
      const msToAdvance =
        minutesToWait * 60 * 1000 -
        info.secondOfMinute * 1000 -
        info.millisecond;
      current = new Date(current.getTime() + msToAdvance);
      continue;
    }

    if (!activeWindow && !nextWindow) {
      const msUntilMidnight =
        (24 * 60 - info.minuteOfDay) * 60 * 1000 -
        info.secondOfMinute * 1000 -
        info.millisecond;
      current = new Date(current.getTime() + msUntilMidnight);
      continue;
    }

    if (activeWindow) {
      const minutesRemainingInWindow = activeWindow.endMinute - info.minuteOfDay;

      if (remainingMinutes < minutesRemainingInWindow) {
        return new Date(current.getTime() + remainingMinutes * 60 * 1000);
      } else {
        const msUntilWindowEnd =
          minutesRemainingInWindow * 60 * 1000 -
          info.secondOfMinute * 1000 -
          info.millisecond;
        remainingMinutes -= minutesRemainingInWindow;
        current = new Date(current.getTime() + msUntilWindowEnd);
      }
    }
  }

  return current;
}

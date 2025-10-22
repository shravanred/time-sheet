'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { employeeService } from '@/lib/api/employeeService';
import { TimeSheetModel, HolidayCalendarDto } from '@/lib/api/types';
import dayjs from 'dayjs';

const months = Array.from({ length: 12 }).map((_, i) => dayjs().month(i).format('MMMM'));

const TimeSheetRegister: React.FC<{ userId?: string }> = ({ userId: propUserId }) => {
  const { state: authState } = useAuth();
  const userId = propUserId ?? authState.user?.userId ?? null;

  const today = dayjs();
  // Week start on Monday
  const [weekStart, setWeekStart] = useState(() => dayjs().startOf('week').add(1, 'day'));

  // dateTasks maps a date string to an array of TimeSheetModel entries for that date
  const [dateTasks, setDateTasks] = useState<Record<string, TimeSheetModel[]>>({});
  const [loading, setLoading] = useState(false);
  const [holidayMap, setHolidayMap] = useState<Record<string, HolidayCalendarDto>>({});
  const [isLocked, setIsLocked] = useState(false);
  // removed auto-save timers; saving will be explicit via Save button

  const [selectedMonth, setSelectedMonth] = useState<number>(today.month());
  const [selectedYear, setSelectedYear] = useState<number>(today.year());

  const fetchData = useCallback(async () => {
    if (!userId) return;
    try {
      setLoading(true);
      const start = weekStart.format('YYYY-MM-DD');
      const end = weekStart.add(6, 'day').format('YYYY-MM-DD');
      const list = await employeeService.viewTimeSheet(start, end);

      const map: Record<string, TimeSheetModel[]> = {};
      for (let i = 0; i < 7; i++) {
        const date = weekStart.add(i, 'day').format('YYYY-MM-DD');
        map[date] = [];
      }

      list.forEach(item => {
        const date = dayjs(item.workDate).format('YYYY-MM-DD');
        if (!map[date]) map[date] = [];
        map[date].push({
          timesheetId: item.timesheetId || undefined,
          workDate: date,
          hoursWorked: Number(item.hoursWorked || 0),
          taskName: item.taskName || '',
          taskDescription: item.taskDescription || '',
        });
      });

      Object.keys(map).forEach(d => {
        if (map[d].length === 0) map[d].push({ workDate: d, hoursWorked: 0, taskName: '', taskDescription: '' });
      });

      setDateTasks(map);
    } catch (err) {
      console.error('fetch timesheets failed', err);
    } finally {
      setLoading(false);
    }
  }, [userId, weekStart]);

  const fetchHolidays = useCallback(async () => {
    try {
      const list = await employeeService.viewHolidayCalendar();
      const map: Record<string, HolidayCalendarDto> = {};
      list.forEach(h => {
        if (h.holidayActive) {
          const key = dayjs(h.holidayDate).format('YYYY-MM-DD');
          map[key] = h;
        }
      });
      setHolidayMap(map);
    } catch (err) {
      console.error('failed to fetch holidays', err);
    }
  }, []);

  useEffect(() => {
    if (authState.isLoading) return;
    if (!userId) return;
    fetchData();
    fetchHolidays();
  }, [authState.isLoading, userId, fetchData, fetchHolidays]);

  const prevWeek = () => setWeekStart(prev => prev.subtract(1, 'week'));
  const nextWeek = () => setWeekStart(prev => {
    const ns = prev.add(1, 'week');
    return ns.isAfter(dayjs()) ? prev : ns;
  });

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekStart]);

  const addTask = (date: string) => {
    if (isLocked) return;
    if (holidayMap[date]) {
      alert(`Cannot add tasks on holiday: ${holidayMap[date].holidayName}`);
      return;
    }
    setDateTasks(prev => {
      const arr = prev[date] ? [...prev[date]] : [];
      arr.push({ workDate: date, hoursWorked: 0, taskName: '', taskDescription: '' });
      return { ...prev, [date]: arr };
    });
  };

  // Delete a task for a date. If index is provided, remove that specific entry; otherwise remove last entry.
  const deleteTask = (date: string, index?: number) => {
    if (isLocked) return;
    setDateTasks(prev => {
      const arr = prev[date] ? [...prev[date]] : [];
      if (arr.length === 0) return prev;
      if (typeof index === 'number') {
        arr.splice(index, 1);
      } else {
        arr.pop();
      }
      // Keep at least one empty row to preserve UI structure
      if (arr.length === 0) arr.push({ workDate: date, hoursWorked: 0, taskName: '', taskDescription: '' });
      return { ...prev, [date]: arr };
    });
  };

  const handleChange = (date: string, index: number, field: keyof TimeSheetModel, value: string | number) => {
    setDateTasks(prev => {
      const arr = prev[date] ? [...prev[date]] : [];
      type ExtendedTimeSheet = TimeSheetModel & { _dirty?: boolean };
      const base = (arr[index] || { workDate: date, hoursWorked: 0, taskName: '', taskDescription: '' }) as ExtendedTimeSheet;
      const item: ExtendedTimeSheet = { ...base };
      // handle fields explicitly to avoid unsafe casts
      if (field === 'hoursWorked') {
        item.hoursWorked = Number(value);
      } else if (field === 'taskName') {
        item.taskName = String(value);
      } else if (field === 'taskDescription') {
        item.taskDescription = String(value);
      }
      item._dirty = true; // mark as changed
      arr[index] = item;
      return { ...prev, [date]: arr };
    });
  };

  // Explicit save helper - save entries for a single date (used by Save button and submit flow)
  const saveDateEntries = async (date: string) => {
    type ExtendedTimeSheet = TimeSheetModel & { _dirty?: boolean };
    const entries: ExtendedTimeSheet[] = (dateTasks[date] || []) as ExtendedTimeSheet[];
    if (entries.length === 0) return;

    // New rows (no timesheetId) with content
    const newEntries = entries.filter(e => !e.timesheetId && (e.taskName || e.taskDescription));
    // Existing rows that were modified
    const existingDirty = entries.filter((e): e is ExtendedTimeSheet => !!e.timesheetId && !!e._dirty);

    try {
      // Register new entries in batch, then map returned ids back into state without refetching
      if (newEntries.length > 0) {
        const toSend = newEntries.map(e => ({ workDate: e.workDate, hoursWorked: Number(e.hoursWorked), taskName: e.taskName, taskDescription: e.taskDescription }));
        console.debug('auto-register payload', toSend);
        const res = await employeeService.registerTimeSheet(toSend);
        // service returns an array of created items
        if (Array.isArray(res) && res.length > 0) {
          setDateTasks(prev => {
            const arr = prev[date] ? [...prev[date]] : [];
            let createdIndex = 0;
            const updated = arr.map(item => {
              if (!item.timesheetId && (item.taskName || item.taskDescription)) {
                const createdItem = res[createdIndex++] || null;
                if (createdItem && createdItem.timesheetId) {
                  return { ...item, timesheetId: createdItem.timesheetId, _dirty: false } as TimeSheetModel & { _dirty?: boolean };
                }
                return { ...item, _dirty: false } as TimeSheetModel & { _dirty?: boolean };
              }
              return item;
            });
            return { ...prev, [date]: updated };
          });
        }
      }

      // Update only dirty existing entries
      for (const ex of existingDirty) {
        try {
          await employeeService.updateTimeSheet(ex);
          // clear dirty flag locally
          setDateTasks(prev => {
            const arr = prev[date] ? [...prev[date]] : [];
            const idx = arr.findIndex(a => a.timesheetId === ex.timesheetId);
            if (idx >= 0) {
              const copy = { ...arr[idx], _dirty: false } as TimeSheetModel & { _dirty?: boolean };
              arr[idx] = copy;
              return { ...prev, [date]: arr };
            }
            return prev;
          });
        } catch (ue) {
          console.error('update failed for', ex, ue);
        }
      }

      // do not refetch entire week to avoid loops; only refetch on explicit actions
    } catch (err) {
      console.error('auto-save failed for', date, err);
    }
  };

  // Save all dates sequentially
  const saveAll = async () => {
    const allDates = Object.keys(dateTasks);
    try {
      setLoading(true);
      for (const d of allDates) {
        await saveDateEntries(d);
      }
      alert('Saved');
    } catch (err) {
      console.error('saveAll failed', err);
      alert('Save failed');
    } finally {
      setLoading(false);
    }
  };

  const validateBeforeSubmit = (): { ok: boolean; messages: string[] } => {
    const msgs: string[] = [];
    const holidayConflicts: string[] = [];
    const missingHours: string[] = [];
    const invalidHours: string[] = [];

    const weekKeys = Array.from({ length: 7 }).map((_, i) => weekStart.add(i, 'day').format('YYYY-MM-DD'));
    weekKeys.forEach(d => {
      const entries = dateTasks[d] || [];
      const isHoliday = !!holidayMap[d];
      const totalHours = entries.reduce((s, e) => s + Number(e.hoursWorked || 0), 0);
      const hasContent = entries.some(e => !!e.taskName || !!e.taskDescription || Number(e.hoursWorked));

      if (isHoliday && hasContent) holidayConflicts.push(`${d} (${holidayMap[d].holidayName})`);
      if (!isHoliday && totalHours === 0) missingHours.push(d);
      entries.forEach((e, idx) => {
        if (e.hoursWorked < 0 || e.hoursWorked > 24) invalidHours.push(`${d} - entry ${idx + 1}`);
      });
    });

    if (holidayConflicts.length) msgs.push(`Holiday conflicts: ${holidayConflicts.join(', ')}`);
    if (missingHours.length) msgs.push(`Missing hours on: ${missingHours.join(', ')}`);
    if (invalidHours.length) msgs.push(`Invalid hours on: ${invalidHours.join(', ')}`);

    return { ok: msgs.length === 0, messages: msgs };
  };

  const submitForApproval = async () => {
    // validate
    if (isLocked) return alert('Timesheet already submitted and locked.');
    const validation = validateBeforeSubmit();
    if (!validation.ok) {
      alert('Validation failed:\n' + validation.messages.join('\n'));
      return;
    }

    try {
      setLoading(true);

      // Ensure all entries are saved first
      await saveAll();

      // Collect all timesheetIds to submit
      const ids = [] as string[];
      Object.keys(dateTasks).forEach(d => {
        const entries = dateTasks[d] || [];
        entries.forEach(e => {
          if (e.timesheetId) ids.push(e.timesheetId);
        });
      });

      // Call approval API (backend endpoint: /employee/timesheet/approvaltomanager)
      await employeeService.submitForApproval({ timesheetIds: ids });

      await fetchData();
      setIsLocked(true);
      alert('Submitted for approval');
    } catch (err) {
      console.error('submit failed', err);
      alert('Submit failed');
    } finally {
      setLoading(false);
    }
  };

  const weekDates = Array.from({ length: 7 }).map((_, i) => weekStart.add(i, 'day'));
  const years = Array.from({ length: 5 }).map((_, i) => today.year() - 2 + i);

  return (
    <div className="p-4">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <button onClick={prevWeek} className="px-2 py-1 bg-gray-200 rounded">←</button>
          <div className="font-semibold">{weekStart.format('MMM DD')} - {weekStart.add(6,'day').format('MMM DD, YYYY')}</div>
          <button onClick={nextWeek} className="px-2 py-1 bg-gray-200 rounded">→</button>
        </div>

        <div className="flex items-center gap-2">
          <select value={selectedMonth} onChange={(e) => { setSelectedMonth(Number(e.target.value)); const ns = dayjs().year(selectedYear).month(Number(e.target.value)).startOf('month').startOf('week').add(1,'day'); setWeekStart(ns); }} className="border p-1 rounded">
            {months.map((m, idx) => <option key={m} value={idx}>{m}</option>)}
          </select>
          <select value={selectedYear} onChange={(e) => { setSelectedYear(Number(e.target.value)); const ns = dayjs().year(Number(e.target.value)).month(selectedMonth).startOf('month').startOf('week').add(1,'day'); setWeekStart(ns); }} className="border p-1 rounded">
            {years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[900px] grid grid-cols-[160px_repeat(7,1fr)] gap-2">
          <div className="bg-gray-50 border p-2">
            <div className="font-medium mb-2">Labels</div>
            <div className="text-sm text-gray-600">Hours Worked</div>
            <div className="h-2" />
            <div className="text-sm text-gray-600">Task Name</div>
            <div className="h-2" />
            <div className="text-sm text-gray-600">Task Description</div>
            <div className="h-4" />
            <div className="flex gap-2 mt-2">
              <button className="px-2 py-1 bg-blue-500 text-white rounded" onClick={saveAll} disabled={isLocked}>Save</button>
              <button className="px-2 py-1 bg-green-500 text-white rounded" onClick={submitForApproval} disabled={isLocked}>Submit for Approval</button>
            </div>
          </div>

          {weekDates.map(d => {
             const dateKey = d.format('YYYY-MM-DD');
             const holiday = holidayMap[dateKey];
             const tasks = dateTasks[dateKey] || [{ workDate: dateKey, hoursWorked: 0, taskName: '', taskDescription: '' }];
             return (
               <div key={dateKey} className="border bg-white p-2">
                 <div className="flex items-center justify-between mb-2">
                   <div>
                     <div className="text-sm font-medium">{d.format('ddd')}</div>
                    <div className="text-xs text-gray-500">{d.format('DD MMM')}{holiday ? ` • ${holiday.holidayName}` : ''}</div>
                   </div>
                 </div>

                 <div className="space-y-3">
                   {tasks.map((t, idx) => (
                     <div key={`${dateKey}-${idx}`} className="p-2 border rounded">
                       <div className="mb-1">
                         <label className="text-xs text-gray-600">Hours</label>
                        <input type="number" value={t.hoursWorked} onChange={(e) => handleChange(dateKey, idx, 'hoursWorked', Number(e.target.value))} className="w-full border p-1 rounded mt-1" disabled={!!holiday || isLocked} />
                       </div>
                       <div className="mb-1">
                         <label className="text-xs text-gray-600">Task</label>
                        <input type="text" value={t.taskName} onChange={(e) => handleChange(dateKey, idx, 'taskName', e.target.value)} className="w-full border p-1 rounded mt-1" disabled={!!holiday || isLocked} />
                       </div>
                       <div>
                         <label className="text-xs text-gray-600">Description</label>
                        <textarea value={t.taskDescription} onChange={(e) => handleChange(dateKey, idx, 'taskDescription', e.target.value)} className="w-full border p-1 rounded mt-1" rows={2} disabled={!!holiday || isLocked} />
                       </div>
                     </div>
                   ))}
                 </div>

                 <div className="mt-2 flex items-center gap-3">
                  <button className="text-sm text-blue-600" onClick={() => addTask(dateKey)} disabled={!!holiday || isLocked}>+ Add Task</button>
                  <button className="text-sm text-red-600" onClick={() => deleteTask(dateKey)} disabled={isLocked}>Delete</button>
                 </div>
               </div>
             );
           })}
        </div>
      </div>

      {loading && <div className="mt-3 text-sm text-gray-500">Saving...</div>}
    </div>
  );
};

export default TimeSheetRegister;




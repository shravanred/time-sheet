'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { employeeService } from '@/lib/api/employeeService';
import { TimeSheetModel, TimeSheetResponse } from '@/lib/api/types';
import dayjs from 'dayjs';

const months = Array.from({ length: 12 }).map((_, i) => dayjs().month(i).format('MMMM'));

const TimeSheetRegister: React.FC<{ userId?: string }> = ({ userId: propUserId }) => {
  const { state: authState } = useAuth();
  const userId = propUserId ?? authState.user?.userId ?? null;

  const today = dayjs();
  // Week start on Monday
  const [weekStart, setWeekStart] = useState(() => dayjs().startOf('week').add(1, 'day'));

  const [dateTasks, setDateTasks] = useState<Record<string, TimeSheetModel[]>>({});
  const [loading, setLoading] = useState(false);
  const saveTimersRef = useRef<Record<string, ReturnType<typeof setTimeout> | null>>({});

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

  useEffect(() => {
    if (authState.isLoading) return;
    if (!userId) return;
    fetchData();
  }, [authState.isLoading, userId, fetchData]);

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
    setDateTasks(prev => {
      const arr = prev[date] ? [...prev[date]] : [];
      arr.push({ workDate: date, hoursWorked: 0, taskName: '', taskDescription: '' });
      return { ...prev, [date]: arr };
    });
    scheduleSave(date);
  };

  const handleChange = (date: string, index: number, field: keyof TimeSheetModel, value: string | number) => {
    setDateTasks(prev => {
      const arr = prev[date] ? [...prev[date]] : [];
      const item = { ...(arr[index] || { workDate: date, hoursWorked: 0, taskName: '', taskDescription: '' }) } as TimeSheetModel & { _dirty?: boolean };
      if (field === 'hoursWorked') {
        item.hoursWorked = Number(value);
      } else {
        (item as any)[field] = String(value);
      }
      item._dirty = true; // mark as changed
      arr[index] = item;
      return { ...prev, [date]: arr };
    });
    scheduleSave(date);
  };

  const scheduleSave = (date: string) => {
    if (saveTimersRef.current[date]) {
      clearTimeout(saveTimersRef.current[date] as any);
    }
    saveTimersRef.current[date] = setTimeout(() => {
      saveDateEntries(date);
      saveTimersRef.current[date] = null;
    }, 1000);
  };

  const saveDateEntries = async (date: string) => {
    const entries = dateTasks[date] || [];
    if (entries.length === 0) return;

    // New rows (no timesheetId) with content
    const newEntries = entries.filter(e => !e.timesheetId && (e.taskName || e.taskDescription));
    // Existing rows that were modified
    const existingDirty = entries.filter(e => !!e.timesheetId && (e as any)._dirty);

    try {
      // Register new entries in batch, then map returned ids back into state without refetching
      if (newEntries.length > 0) {
        const toSend = newEntries.map(e => ({ workDate: e.workDate, hoursWorked: Number(e.hoursWorked), taskName: e.taskName, taskDescription: e.taskDescription }));
        console.debug('auto-register payload', toSend);
        const res = await employeeService.registerTimeSheet(toSend);

        // If backend returned created objects, merge timesheetIds into local state
        const created = (res && (res.response || res)) as any;
        if (Array.isArray(created) && created.length > 0) {
          setDateTasks(prev => {
            const arr = prev[date] ? [...prev[date]] : [];
            let createdIndex = 0;
            const updated = arr.map(item => {
              if (!item.timesheetId && (item.taskName || item.taskDescription)) {
                const createdItem = created[createdIndex++] || null;
                if (createdItem && createdItem.timesheetId) {
                  return { ...item, timesheetId: createdItem.timesheetId, _dirty: false } as TimeSheetModel & { _dirty?: boolean };
                }
                return { ...item, _dirty: false } as TimeSheetModel & { _dirty?: boolean };
              }
              return item;
            });
            return { ...prev, [date]: updated };
          });
        } else if (res && Array.isArray(res)) {
          // fallback if service returned array directly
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

  const submitForApproval = async () => {
    const allDates = Object.keys(dateTasks);
    try {
      setLoading(true);
      for (const d of allDates) {
        const entries = dateTasks[d] || [];
        if (entries.length === 0) continue;

        const newEntries = entries.filter(e => !e.timesheetId && (e.taskName || e.taskDescription));
        const existing = entries.filter(e => !!e.timesheetId);

        if (newEntries.length > 0) {
          const toSend = newEntries.map(e => ({ workDate: e.workDate, hoursWorked: Number(e.hoursWorked), taskName: e.taskName, taskDescription: e.taskDescription }));
          await employeeService.registerTimeSheet(toSend);
        }

        for (const ex of existing) {
          await employeeService.updateTimeSheet(ex);
        }
      }

      await fetchData();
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
            <button className="mt-2 px-2 py-1 bg-green-500 text-white rounded" onClick={submitForApproval}>Submit for Approval</button>
          </div>

          {weekDates.map(d => {
            const dateKey = d.format('YYYY-MM-DD');
            const tasks = dateTasks[dateKey] || [{ workDate: dateKey, hoursWorked: 0, taskName: '', taskDescription: '' }];
            return (
              <div key={dateKey} className="border bg-white p-2">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <div className="text-sm font-medium">{d.format('ddd')}</div>
                    <div className="text-xs text-gray-500">{d.format('DD MMM')}</div>
                  </div>
                  <button title="Add task" onClick={() => addTask(dateKey)} className="text-green-600 font-bold">➕</button>
                </div>

                <div className="space-y-3">
                  {tasks.map((t, idx) => (
                    <div key={`${dateKey}-${idx}`} className="p-2 border rounded">
                      <div className="mb-1">
                        <label className="text-xs text-gray-600">Hours</label>
                        <input type="number" value={t.hoursWorked} onChange={(e) => handleChange(dateKey, idx, 'hoursWorked', Number(e.target.value))} className="w-full border p-1 rounded mt-1" />
                      </div>
                      <div className="mb-1">
                        <label className="text-xs text-gray-600">Task</label>
                        <input type="text" value={t.taskName} onChange={(e) => handleChange(dateKey, idx, 'taskName', e.target.value)} className="w-full border p-1 rounded mt-1" />
                      </div>
                      <div>
                        <label className="text-xs text-gray-600">Description</label>
                        <textarea value={t.taskDescription} onChange={(e) => handleChange(dateKey, idx, 'taskDescription', e.target.value)} className="w-full border p-1 rounded mt-1" rows={2} />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-2">
                  <button className="text-sm text-blue-600" onClick={() => addTask(dateKey)}>+ Add Task</button>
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




'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '@/context/AuthContext';
import { employeeService } from '@/lib/api/employeeService';
import { TimeSheetModel, HolidayCalendarDto } from '@/lib/api/types';
import { TimeSheetModel, HolidayCalendarDto } from '@/lib/api/types';
import dayjs from 'dayjs';
import { Plus, Trash2 } from 'lucide-react';

interface TaskRow {
  id: string;
  taskName: string;
  hours: Record<string, number>;
  // allow undefined values when mapping before ids are set
  timesheetIds?: Record<string, string | undefined>;
  _dirty?: boolean;
}

const TimeSheetRegister: React.FC = () => {
  const { state } = useAuth();
  const userId = state.user?.userId ?? null;

  const [weekStart, setWeekStart] = useState(() =>
    dayjs().startOf('week').add(1, 'day')
  ); // Monday
  const [rows, setRows] = useState<TaskRow[]>([]);
  const [holidayMap, setHolidayMap] = useState<Record<string, HolidayCalendarDto>>({});
  const [isLocked, setIsLocked] = useState(false);
  const [loading, setLoading] = useState(false);
  // Inline messages to show validation / success / error on page (not alert)
  const [messages, setMessages] = useState<{ id: string; type: 'success'|'error'|'info'; text: string }[]>([]);
  const pushMessage = (type: 'success'|'error'|'info', text: string) => {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2,6);
    setMessages(prev => [...prev, { id, type, text }]);
    setTimeout(() => setMessages(prev => prev.filter(m => m.id !== id)), 6000);
  };

  // Confirm dialogs state
  const [confirmDelete, setConfirmDelete] = useState<{ open: boolean; rowIndex: number | null }>({ open: false, rowIndex: null });
  const [confirmSubmit, setConfirmSubmit] = useState<boolean>(false);

  const weekDates = useMemo(
    () => Array.from({ length: 7 }).map((_, i) => weekStart.add(i, 'day')),
    [weekStart]
  );

  // 🔹 Fetch holidays
  const fetchHolidays = useCallback(async () => {
    try {
      const holidays = await employeeService.viewHolidayCalendar();
      const map: Record<string, HolidayCalendarDto> = {};
      holidays.forEach((h: HolidayCalendarDto) => {
        if (h.holidayActive)
          map[dayjs(h.holidayDate).format('YYYY-MM-DD')] = h;
      });
      setHolidayMap(map);
    } catch (err) {
      console.error('Error fetching holidays', err);
    }
  }, []);

  // 🔹 Fetch weekly timesheets
  const fetchData = useCallback(async () => {
    if (!userId) return;
    try {
      setLoading(true);
      const start = weekStart.format('YYYY-MM-DD');
      const end = weekStart.add(6, 'day').format('YYYY-MM-DD');
      const list: TimeSheetModel[] = await employeeService.viewTimeSheet(start, end);

      const grouped: Record<string, TaskRow> = {};
      list.forEach(item => {
        const date = dayjs(item.workDate).format('YYYY-MM-DD');
        const task = item.taskName || 'Untitled';
        if (!grouped[task]) {
          grouped[task] = {
            id: task + Math.random().toString(16).slice(2, 6),
            taskName: task,
            hours: {},
            timesheetIds: {},
          };
        }
        grouped[task].hours[date] = Number(item.hoursWorked || 0);
        if (item.timesheetId)
          grouped[task].timesheetIds![date] = item.timesheetId;
      });

      const finalRows = Object.values(grouped);
      if (finalRows.length === 0) {
        finalRows.push({
          id: 'row0',
          taskName: '',
          hours: Object.fromEntries(weekDates.map(d => [d.format('YYYY-MM-DD'), 0])),
        });
      }
      setRows(finalRows);
    } catch (err) {
      console.error('Failed to fetch timesheet', err);
    } finally {
      setLoading(false);
    }
  }, [userId, weekStart, weekDates]);

  useEffect(() => {
    fetchData();
    fetchHolidays();
  }, [fetchData, fetchHolidays]);

  // 🔹 Row operations
  const addRow = () => {
    if (isLocked) return;
    const id = 'r' + Date.now();
    const hours = Object.fromEntries(weekDates.map(d => [d.format('YYYY-MM-DD'), 0]));
    setRows(prev => [...prev, { id, taskName: '', hours }]);
  };

  const deleteRow = (index: number) => {
    if (isLocked) { pushMessage('info', 'Timesheet is locked'); return; }
    // ask for confirmation before deleting
    setConfirmDelete({ open: true, rowIndex: index });
  };

  const handleChange = (rowIndex: number, date: string, value: number) => {
    if (isLocked) return;
    setRows(prev => {
      const copy = [...prev];
      copy[rowIndex].hours[date] = Number(value);
      copy[rowIndex]._dirty = true;
      return copy;
    });
  };

  const handleTaskNameChange = (rowIndex: number, name: string) => {
    if (isLocked) return;
    setRows(prev => {
      const copy = [...prev];
      copy[rowIndex].taskName = name;
      copy[rowIndex]._dirty = true;
      return copy;
    });
  };

  // 🔹 Total hours per day
  const dayTotals = useMemo(() => {
    const keys = weekDates.map(d => d.format('YYYY-MM-DD'));
    return keys.map(k =>
      rows.reduce((sum, r) => sum + (r.hours[k] ? Number(r.hours[k]) : 0), 0)
    );
  }, [rows, weekDates]);

  // 🔹 Save logic (update existing or create new)
  const saveAll = async () => {
    try {
      setLoading(true);

      const toCreate: TimeSheetModel[] = [];
      const toUpdate: TimeSheetModel[] = [];

      rows.forEach(r => {
        Object.entries(r.hours).forEach(([date, hours]) => {
          const tsId = r.timesheetIds?.[date];
          if (hours > 0 && r.taskName) {
            const base: TimeSheetModel = {
              workDate: date,
              hoursWorked: hours,
              taskName: r.taskName,
              taskDescription: '',
              timesheetId: tsId,
            };

            if (!tsId) {
              toCreate.push(base);
            } else if (r._dirty) {
              toUpdate.push(base);
            }
          }
        });
      });

      // 🟢 Create new
      if (toCreate.length > 0) {
        const created = await employeeService.registerTimeSheet(toCreate);
        if (created && Array.isArray(created)) {
          created.forEach((item: TimeSheetModel) => {
            setRows(prev => prev.map(r => {
              if (r.taskName === item.taskName) {
                const newTimesheetIds: Record<string, string | undefined> = { ...(r.timesheetIds || {}) };
                newTimesheetIds[item.workDate] = item.timesheetId;
                return { ...r, timesheetIds: newTimesheetIds } as TaskRow;
              }
              return r as TaskRow;
            }));
          });
        }
      }

      // 🟢 Update existing
      for (const upd of toUpdate) {
        try {
          await employeeService.updateTimeSheet(upd);
        } catch (err) {
          console.error('Update failed for', upd, err);
        }
      }

      await fetchData();
      pushMessage('success', 'Save successful');
    } catch (err) {
      console.error(err);
      pushMessage('error', 'Save failed');
    } finally {
      setLoading(false);
    }
  };

  const runValidation = (): { ok: boolean; messages: string[] } => {
    const msgs: string[] = [];
    // 1. any row with hours >0 must have taskName
    rows.forEach((r, ri) => {
      const anyHours = Object.values(r.hours).some(h => Number(h) > 0);
      if (anyHours && (!r.taskName || r.taskName.trim() === '')) msgs.push(`Row ${ri + 1}: task name required when hours present`);
      // per-cell bounds
      Object.entries(r.hours).forEach(([d, h]) => {
        if (h < 0 || h > 24) msgs.push(`${d}: invalid hours in row ${ri + 1}`);
      });
    });

    // 2. per-day total zero on non-holiday days
    const keys = weekDates.map(d => d.format('YYYY-MM-DD'));
    keys.forEach(k => {
      const total = rows.reduce((s, r) => s + (Number(r.hours[k] || 0)), 0);
      const day = dayjs(k).day(); // 0 = Sunday, 6 = Saturday
      const isWeekend = day === 0 || day === 6;
      // If it's a holiday and there are entries -> conflict
      if (holidayMap[k] && total > 0) msgs.push(`${k}: entries present on holiday ${holidayMap[k].holidayName}`);
      // If not a holiday and not a weekend, require hours > 0
      if (!holidayMap[k] && !isWeekend && total === 0) msgs.push(`${k}: total hours are 0`);
    });

    return { ok: msgs.length === 0, messages: msgs };
  };

  // 🔹 Submit for approval
  const submitForApproval = async () => {
    if (isLocked) { pushMessage('info','Already submitted'); return; }
    // open submit confirmation
    setConfirmSubmit(true);
  };

  const confirmSubmitYes = async () => {
    setConfirmSubmit(false);
    const validation = runValidation();
    if (!validation.ok) {
      validation.messages.forEach(m => pushMessage('error', m));
      return;
    }

    try {
      setLoading(true);
      await saveAll();
      const start = weekStart.format('YYYY-MM-DD');
      const end = weekStart.add(6, 'day').format('YYYY-MM-DD');
      const list = await employeeService.viewTimeSheet(start, end);
      const ids = list.map(it => it.timesheetId).filter(Boolean) as string[];
      if (ids.length === 0) { pushMessage('info','No timesheet entries to submit'); return; }
      await employeeService.submitForApproval({ timesheetIds: ids });
      setIsLocked(true);
      pushMessage('success','Submitted for approval');
      // backend should trigger approval email — TODO: confirm backend behavior
      await fetchData();
    } catch (err) {
      console.error('submit failed', err);
      pushMessage('error','Submit failed');
    } finally {
      setLoading(false);
    }
  };

  const confirmSubmitNo = () => setConfirmSubmit(false);

  return (
    <div className="p-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="text-lg font-semibold">
          {weekStart.format('MMM D')} - {weekStart.add(6, 'day').format('MMM D, YYYY')}
        </div>
        <div className="space-x-2">
          <button
            onClick={() => setWeekStart(prev => prev.subtract(1, 'week'))}
            className="px-3 py-1 border rounded"
          >
            ← Previous
          </button>
          <button
            onClick={() => setWeekStart(prev => prev.add(1, 'week'))}
            className="px-3 py-1 border rounded"
          >
            Next →
          </button>
          <button
            onClick={saveAll}
            disabled={loading || isLocked}
            className="px-3 py-1 bg-blue-600 text-white rounded disabled:opacity-50"
          >
            Save
          </button>
          <button
            onClick={submitForApproval}
            disabled={loading || isLocked}
            className="px-3 py-1 bg-green-600 text-white rounded disabled:opacity-50"
          >
            Submit for Approval
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto border rounded-lg shadow">
        <table className="min-w-full border-collapse">
          <thead className="bg-gray-100">
            <tr>
              <th className="border p-2 text-left">
                Task{' '}
                <button onClick={addRow}>
                  <Plus size={16} className="inline ml-1 text-blue-600" />
                </button>
              </th>
              {weekDates.map(d => {
                const key = d.format('YYYY-MM-DD');
                const isHoliday = holidayMap[key];
                return (
                  <th key={key} className="border p-2 text-center">
                    {d.format('DD ddd')}
                    {isHoliday && (
                      <div className="text-xs text-red-500">
                        {isHoliday.holidayName}
                      </div>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={row.id}>
                <td className="border p-2">
                  <div className="flex items-center gap-2">
                    <button onClick={() => deleteRow(rowIndex)}>
                      <Trash2 size={14} className="text-red-500" />
                    </button>
                    <input
                      type="text"
                      className="border rounded px-2 py-1 w-full"
                      value={row.taskName}
                      placeholder="Task name"
                      onChange={e => handleTaskNameChange(rowIndex, e.target.value)}
                      disabled={isLocked}
                    />
                  </div>
                </td>
                {weekDates.map(d => {
                  const key = d.format('YYYY-MM-DD');
                  const isHoliday = holidayMap[key];
                  return (
                    <td key={key} className="border p-2 text-center">
                      <input
                        type="number"
                        className="border rounded px-2 py-1 w-20 text-center"
                        value={row.hours[key] ?? 0}
                        disabled={isLocked || !!isHoliday}
                        onChange={e =>
                          handleChange(rowIndex, key, Number(e.target.value))
                        }
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-gray-50 font-semibold">
              <td className="border p-2 text-right">Total</td>
              {dayTotals.map((t, i) => (
                <td key={i} className="border p-2 text-center">
                  {t}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Inline messages */}
      <div className="mb-3 space-y-2">
        {messages.map(m => (
          <div key={m.id} className={`p-2 rounded ${m.type==='success' ? 'bg-green-100 text-green-800' : m.type==='error' ? 'bg-red-100 text-red-800' : 'bg-blue-100 text-blue-800'}`}>
            {m.text}
          </div>
        ))}
      </div>

      {/* Toasts and confirm modals rendered inline */}
      {/* Confirm Delete Modal */}
      {confirmDelete.open && confirmDelete.rowIndex !== null && (
        <div className="fixed inset-0 flex items-center justify-center bg-black bg-opacity-30 z-50">
          <div className="bg-white p-4 rounded shadow max-w-md w-full">
            <div className="text-lg font-semibold mb-2">Confirm delete</div>
            <div className="mb-4">Are you sure you want to delete this row? This will remove saved entries from the server.</div>
            <div className="flex justify-end gap-2">
              <button className="px-3 py-1 border rounded" onClick={() => setConfirmDelete({ open: false, rowIndex: null })}>Cancel</button>
              <button className="px-3 py-1 bg-red-600 text-white rounded" onClick={async () => {
                const idx = confirmDelete.rowIndex!;
                const row = rows[idx];
                if (!row) { setConfirmDelete({ open: false, rowIndex: null }); return; }
                // delete persisted timesheets if any
                try {
                  setLoading(true);
                  const ids = Object.values(row.timesheetIds || {}).filter((v): v is string => Boolean(v));
                  for (const id of ids) {
                    await employeeService.deleteTimeSheet(id);
                  }
                  setRows(prev => prev.filter((_, i) => i !== idx));
                  pushMessage('success','Deleted successfully');
                  // refresh
                  await fetchData();
                } catch (err) {
                  console.error('delete failed', err);
                  pushMessage('error','Delete failed');
                } finally {
                  setLoading(false);
                  setConfirmDelete({ open: false, rowIndex: null });
                }
              }}>Delete</button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Submit Modal */}
      {confirmSubmit && (
        <div className="fixed inset-0 flex items-center justify-center bg-black bg-opacity-30 z-50">
          <div className="bg-white p-4 rounded shadow max-w-md w-full">
            <div className="text-lg font-semibold mb-2">Submit for approval</div>
            <div className="mb-4">Do you want to submit the timesheet for approval?</div>
            <div className="flex justify-end gap-2">
              <button className="px-3 py-1 border rounded" onClick={confirmSubmitNo}>Cancel</button>
              <button className="px-3 py-1 bg-green-600 text-white rounded" onClick={confirmSubmitYes}>Yes, submit</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TimeSheetRegister;

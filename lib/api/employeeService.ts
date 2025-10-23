// lib/api/employeeService.ts
import api from './axios';
import { TimeSheetModel, TimeSheetResponse, TimeSheetResponseDto, WebResponseDTOListTimesheet, HolidayCalendarDto, WebResponseDTOListHoliday } from './types';
import { TimeSheetModel, TimeSheetResponse, TimeSheetResponseDto, WebResponseDTOListTimesheet, HolidayCalendarDto, WebResponseDTOListHoliday } from './types';

export const employeeService = {
  // Fetch list of timesheets for the current logged-in employee between startDate and endDate
  viewTimeSheet: async (startDate?: string, endDate?: string): Promise<TimeSheetResponse[]> => {
    const res = await api.get<WebResponseDTOListTimesheet>('/employee/view/timesheet', {
      params: { startDate, endDate },
    });

    const list: TimeSheetResponseDto[] = res.data?.response || [];

    // Map backend TimeSheetResponseDto => frontend TimeSheetResponse
    return list.map((item: TimeSheetResponseDto) => ({
      timesheetId: item.timesheetId ?? '',
      workDate: item.workDate ?? '',
      hoursWorked: item.workedHours ?? 0,
      taskName: item.taskName ?? '',
      taskDescription: item.taskDescription ?? '',
      status: item.status ?? 'Draft',
    }));
  },

  // Register a new timesheet (accept single or multiple entries)
  registerTimeSheet: async (timeSheetOrList: TimeSheetModel | TimeSheetModel[]) => {
    const list = Array.isArray(timeSheetOrList) ? timeSheetOrList : [timeSheetOrList];

    // Normalize each entry to backend expected shape
    const payload = list.map((ts) => ({
      workDate: ts.workDate,
      hoursWorked: Number(ts.hoursWorked),
      taskName: ts.taskName ?? '',
      taskDescription: ts.taskDescription ?? '',
      // include timesheetId only if present (create may ignore it)
      ...(ts.timesheetId ? { timesheetId: ts.timesheetId } : {}),
    }));

    console.debug('[employeeService] registerTimeSheet payload (array):', payload);
    const res = await api.post('/employee/timesheet/register', payload);

    // Normalize response: backend may return WebResponseDTO with `response` array or direct array
    const raw = res?.data as unknown;
    let arr: unknown[] = [];
    const raw = res?.data as unknown;
    let arr: unknown[] = [];
    if (raw) {
      if (Array.isArray(raw)) arr = raw;
      else {
        const obj = raw as Record<string, unknown>;
        if (Array.isArray(obj.response)) arr = obj.response as unknown[];
        else if (Array.isArray(obj.data)) arr = obj.data as unknown[];
        else arr = [];
      }
      else {
        const obj = raw as Record<string, unknown>;
        if (Array.isArray(obj.response)) arr = obj.response as unknown[];
        else if (Array.isArray(obj.data)) arr = obj.data as unknown[];
        else arr = [];
      }
    }

    // Map to a consistent shape
    const mapped = arr.map((it) => {
      const obj = it as Record<string, unknown>;
      const timesheetId = (obj['timesheetId'] ?? obj['id'] ?? '') as string;
      const workDate = (obj['workDate'] ?? obj['workedDate'] ?? '') as string;
      const hoursWorked = Number(obj['hoursWorked'] ?? obj['workedHours'] ?? 0);
      const taskName = (obj['taskName'] ?? obj['task'] ?? '') as string;
      const taskDescription = (obj['taskDescription'] ?? obj['description'] ?? '') as string;
      return { timesheetId, workDate, hoursWorked, taskName, taskDescription };
    });
    const mapped = arr.map((it) => {
      const obj = it as Record<string, unknown>;
      const timesheetId = (obj['timesheetId'] ?? obj['id'] ?? '') as string;
      const workDate = (obj['workDate'] ?? obj['workedDate'] ?? '') as string;
      const hoursWorked = Number(obj['hoursWorked'] ?? obj['workedHours'] ?? 0);
      const taskName = (obj['taskName'] ?? obj['task'] ?? '') as string;
      const taskDescription = (obj['taskDescription'] ?? obj['description'] ?? '') as string;
      return { timesheetId, workDate, hoursWorked, taskName, taskDescription };
    });

    return mapped;
  },

  // Update an existing timesheet (backend expects timesheetId as @RequestParam and model fields as form data)
  updateTimeSheet: async (timeSheet: TimeSheetModel) => {
    const form = new URLSearchParams();
    form.append('workDate', timeSheet.workDate);
    form.append('hoursWorked', String(Number(timeSheet.hoursWorked)));
    form.append('taskName', timeSheet.taskName ?? '');
    form.append('taskDescription', timeSheet.taskDescription ?? '');

    console.debug('[employeeService] updateTimeSheet form:', Object.fromEntries(form.entries()), 'timesheetIdParam:', timeSheet.timesheetId);

    const res = await api.put('/employee/timesheet/update', form.toString(), {
      params: { timesheetId: timeSheet.timesheetId },
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });

    return res.data;
  },

  // Submit timesheets for manager approval
  submitForApproval: async (payload: { timesheetIds: string[] }) => {
    // Backend expects GET /employee/timesheet/approvaltomanager?timesheetIds=<uuid>&timesheetIds=<uuid>
    const res = await api.get('/employee/timesheet/approvaltomanager', {
      params: { timesheetIds: payload.timesheetIds },
    });
    return res.data;
  },

  // Delete a timesheet entry by id
  deleteTimeSheet: async (timesheetId: string) => {
    if (!timesheetId) return null;
    // backend expects DELETE /employee/timesheet/delete?timesheetId=...
    const res = await api.delete('/employee/timesheet/delete', { params: { timesheetId } });
    return res.data;
  },

  // Fetch holiday calendar
  viewHolidayCalendar: async (): Promise<HolidayCalendarDto[]> => {
    const res = await api.get<WebResponseDTOListHoliday>('/holidays/view/calendar');
    const list = res.data?.response || [];
    return list.map(h => ({
      holidayCalendarId: h.holidayCalendarId,
      holidayName: h.holidayName,
      calendarDescription: h.calendarDescription,
      holidayDate: h.holidayDate,
      locationRegion: h.locationRegion,
      holidayType: h.holidayType,
      recurrenceRule: h.recurrenceRule,
      calendarCountryCode: h.calendarCountryCode,
      createdByAdminId: h.createdByAdminId,
      holidayActive: h.holidayActive,
    }));
  },
};

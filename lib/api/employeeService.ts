// // lib/api/employeeService.ts
// import api from './axios';
// import { TimeSheetModel, WebResponseDTOTimeSheet, TimeSheet } from './types';

// export const employeeService = {
//   async registerTimeSheet(timeSheetModel: TimeSheetModel): Promise<TimeSheet> {
//     const response = await api.post<WebResponseDTOTimeSheet>('/employee/timesheet/register', timeSheetModel);
//     if (response.data.flag) {
//       return response.data.response;
//     }
//     throw new Error(response.data.message || 'Failed to register timesheet');
//   },

//   // 👇 NEW FUNCTION: Fetch all timesheets for the logged-in employee
//   async getEmployeeTimeSheets(): Promise<TimeSheet[]> {
//     try {
//       const response = await api.get<WebResponseDTOTimeSheet>('/employee/timesheet/all');
//       if (response.data.flag) {
//         return response.data.response as unknown as TimeSheet[];
//       }
//       throw new Error(response.data.message || 'Failed to fetch timesheets');
//     } catch (error: any) {
//       throw new Error(error.response?.data?.message || 'Failed to load timesheets');
//     }
//   },
// };


// // lib/api/employeeService.ts
// import api from './axios';
// import { WebResponseDTOTimeSheet, WebResponseDTOListTimesheet, TimeSheetModel } from "./types";


// export const employeeService = {
//   /** 🔹 Register or update a timesheet entry */
//   async registerTimeSheet(data: TimeSheetModel): Promise<WebResponseDTOTimeSheet> {
//     const response = await api.post<WebResponseDTOTimeSheet>(
//       '/web/api/v1/employee/timesheet/register',
//       data
//     );
//     return response.data;
//   },

//   /** 🔹 Fetch all timesheets for a given employee */
//   async viewTimeSheet(employeeId?: string): Promise<WebResponseDTOListTimesheet> {
//     const response = await api.get<WebResponseDTOListTimesheet>(
//       '/web/api/v1/employee/view/timesheet',
//       {
//         params: { employeeId },
//       }
//     );
//     return response.data;
//   },
// };



import api from './axios';
import { TimeSheetModel, TimeSheetResponse, TimeSheetResponseDto, WebResponseDTOListTimesheet } from './types';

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
    const raw = res?.data;
    let arr: any[] = [];
    if (raw) {
      if (Array.isArray(raw)) arr = raw;
      else if (Array.isArray(raw.response)) arr = raw.response;
      else if (Array.isArray(raw.data)) arr = raw.data;
      else arr = [];
    }

    // Map to a consistent shape
    const mapped = arr.map((it) => ({
      timesheetId: it.timesheetId ?? it.id ?? '',
      workDate: it.workDate ?? it.workedDate ?? '',
      hoursWorked: Number(it.hoursWorked ?? it.workedHours ?? 0),
      taskName: it.taskName ?? it.task ?? '',
      taskDescription: it.taskDescription ?? it.description ?? '',
    }));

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
};

export interface Person { name: string; kind: 'couple'|'controller'|'staff'; role: string; admin?: boolean; guestRead?: boolean; checkin?: boolean; disabled?: boolean; googleSub?: string; email?: string }
export interface Activity { id: string; phase: string; start: number; end: number; name: string; description: string; people: string; prep: string; ready: string; cue: string; endCondition: string; fallback: string; items: string; planning: string }
export interface Task { id: string; activity: string; name: string; when: string; type: string; owner: string; reporter: string; lead?: number|null; trigger?: string; scope: string; gate: string; criteria: string; fallback?: string; resources?: string }
export interface Resource { id: string; category: string; name: string; activities: string; quantity: string; owner: string; deadline: string; criteria: string; status: string; note: string; hasLink: boolean; url?: string; file?: { id: string; name: string; size: number; type: string } }
export interface Seed { activities: Activity[]; tasks: Task[]; resources: Resource[]; people: Person[] }
export interface Note { who: string; time: string; body: string; at?: string }
export interface Result { actor: string; time: string; at?: string }
export interface ExtraTask extends Task { assignees: string[]; createdBy: string; createdAt: string; completionMode: 'shared'|'individual'; responses: Record<string,Result>; sharedResult: Result|null; history: { actor: string; time: string; text: string }[] }
export interface Issue { id: string; activity: string; task?: string; title: string; body: string; by: string; assignee: string; assignedBy?: string; participants?: string[]; priority: 'urgent'|'later'; state: 'open'|'processing'|'review'|'resolved'; notes: Note[] }
export interface Message {
  pushTargets?: string[];
  pushMode?: 'all'|'selected'|'none';
  confirmMode?: 'all'|'selected'|'none';
  period?: 'general'|'activity'|'important';
  untilActivity?: string;
  actor?: string;
  withdrawn?: {by:string; at:string; time:string; reason:'manual'|'activity'};
  id: string; by: string; text: string; time: string; at: string; type: 'chat'|'notice'|'system'|'cast'; mentions: string[]; audience?: string[]; targets?: string[]; acks?: string[]; ackTimes?: Record<string,string>; demo?: boolean; taskId?: string; issueId?: string }
// 賓客：group 分組、host 誰的客人、seat 座位代號（見 shared/seats.ts）、cake 喜餅份數（null＝名單未註明）、rsvp 有值＝名單標示不出席或未定。
// table／count 是 V14 的舊欄位，只為了讀得懂舊資料。
export interface Guest { id: string; name: string; session: '午宴'|'晚宴'; group?: string; host?: string; seat?: string; cake?: number|null; rsvp?: string; arrived: boolean; at: string; by: string; table?: number; count?: number }
export interface GameTable { n: number; ready: boolean; done: boolean; rule?: string; items?: string; method?: string; fallback?: string; startedAt?: string; finishedAt?: string; elapsed?: number }
export interface Audit { id: string; who: string; text: string; time: string; at: string; type: string; target?: string }
export interface Settings { eventDate: string; timezone: 'Asia/Taipei'; venue: string; gameRules: string; gameMinutes: number; confirmed: boolean }
export interface State {
  revision: number; versions: Record<string,number>; current: string; started: boolean; completed: string[]; hold: boolean;
  schedulePins?: Record<string,{start:number,end:number}>;
  offsets: Record<string,number>; endOffsets: Record<string,number>; actualStarts: Record<string,number>; actualEnds: Record<string,number>;
  taskState: Record<string,'pending'|'done'|'fallback'|'issue'>; taskNotes: Record<string,Note[]>; overrides: Record<string,string>;
  unitDone: Record<string,Result>; tableNames: Record<string,Record<string,string>>;
  extra: ExtraTask[]; guests: Guest[]; issues: Issue[]; messages: Message[]; tables: GameTable[];
  seen: Record<string,string[]>; noticeRead: Record<string,string[]>; logs: Audit[]; people: Person[];
  resourceEdits: Record<string,Partial<Resource>>; settings: Settings; trainingClock: number;
}
export class AppError extends Error { constructor(public status: number, message: string, public code = 'INVALID') { super(message); } }
export function assert(condition: unknown, status: number, message: string, code = 'INVALID'): asserts condition { if (!condition) throw new AppError(status,message,code); }

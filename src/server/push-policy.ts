import type { State, Task } from '../shared/model.js';
import { fstart, fend, resolved } from '../shared/rules.js';
import type { Command } from './commands.js';
import { seed, seed as defaultSeed } from './seed.js';

export type PushKind = 'notice' | 'assignment' | 'urgent' | 'mention' | 'schedule' | 'reminder' | 'test';
export interface PushIntent {
  key: string; kind: PushKind; target: string; person: string; version: string;
  dueAt: number; expiresAt: number;
}
export const pushLabels: Record<PushKind, string> = {
  notice: '有重要公告待你查看', assignment: '有工作指派給你', urgent: '有緊急異常需要處理',
  mention: '有人在通訊中提及你', schedule: '你的活動時間已更新', reminder: '你的工作即將開始', test: '手機背景通知測試',
};
export function eventEnded(s: State) {
  return seed.activities.every(a => s.completed.includes(a.id));
}
export function taskRecipients(s: State, t: Task) {
  const override = s.overrides[t.id];
  return s.people.filter(p => !p.disabled && (override ? p.name === override :
    t.reporter === p.name || t.owner.includes(p.name) || (p.kind === 'couple' && t.owner.includes('新人')))).map(p => p.name);
}
const active = (s: State, name: string) => s.people.some(p => p.name === name && !p.disabled);
const extraPending = (s: State, id: string, name: string) => {
  const t = s.extra.find(t => t.id === id);
  return !!t && t.assignees.includes(name) && (t.completionMode === 'shared' ? !t.sharedResult : !t.responses[name]);
};
export function commandIntents(before: State, s: State, c: Command, by: string, now: number): PushIntent[] {
  if (eventEnded(s)) return [];
  const result: PushIntent[] = [];
  const add = (kind: PushKind, target: string, recipients: string[], version = String(s.revision)) => {
    for (const person of new Set(recipients)) if (person !== by && active(s, person)) {
      result.push({key: `${c.id}:${kind}:${target}:${person}`, kind, target, person, version,
        dueAt: now, expiresAt: now + (kind === 'urgent' ? 15 : 60) * 60000});
    }
  };
  const oldMessages = new Set(before.messages.map(m => m.id));
  for (const m of s.messages.filter(m => !oldMessages.has(m.id))) {
    if (c.type === 'notice.create' && m.type === 'notice') add('notice', m.id, m.pushTargets ?? m.targets ?? []);
    if (c.type === 'message.send' && m.type === 'chat') add('mention', m.id, m.mentions.filter(n => !m.audience || m.audience.includes(n)));
    if (['extra.create', 'extra.assign'].includes(c.type) && m.taskId) {
      const t = s.extra.find(t => t.id === m.taskId);
      if (t) add('assignment', t.id, t.assignees, String(s.versions['extra:' + t.id] || 0));
    }
    if (['issue.create', 'issue.assign', 'issue.reopen'].includes(c.type) && m.issueId) {
      const x = s.issues.find(x => x.id === m.issueId);
      if (x?.priority === 'urgent') add('urgent', x.id,
        [...s.people.filter(p => p.admin && !p.disabled).map(p => p.name), x.assignee, x.by].filter(Boolean),
        String(s.versions['issue:' + x.id] || 0));
    }
  }
  if (c.type === 'task.assign') add('assignment', c.target, [String(c.data.who)], String(s.versions['assignment:' + c.target] || 0));
  if (['activity.delay', 'activity.complete', 'settings.update'].includes(c.type)) {
    const changed = seed.activities.filter(a => !s.completed.includes(a.id) &&
      (fstart(before, a) !== fstart(s, a) || fend(before, a) !== fend(s, a) || before.settings.eventDate !== s.settings.eventDate));
    // One notification per affected person, even when many dependent activities move.
    const recipients = new Map<string, string>();
    for (const a of changed) {
      const names = [...seed.tasks.filter(t => t.activity === a.id).flatMap(t => taskRecipients(s, t)),
        ...s.extra.filter(t => t.activity === a.id).flatMap(t => t.assignees),
        ...s.people.filter(p => p.admin || a.people.includes(p.name)).map(p => p.name)];
      for (const name of names) if (!recipients.has(name)) recipients.set(name, a.id);
    }
    for (const [name, target] of recipients) add('schedule', target, [name], String(s.versions.schedule || 0));
  }
  return result;
}

export function reminderMinute(s: State, t: Task,seed=defaultSeed) {
    const a = seed.activities.find(a => a.id === t.activity);
    if (!a) return null;
    let minute = t.id === 'L07-R02' ? fstart(s, seed.activities.find(a => a.id === 'L08')!) - 15 :
      t.when === '開始前' ? fstart(s, a) - (t.lead || 0) : t.when === '交接時' ? fend(s, a) : fstart(s, a);
    if (t.when === '開始前' && t.trigger && s.actualStarts[t.trigger] != null)
      minute = Math.min(minute, s.actualStarts[t.trigger]);
    return minute;
}

export function reminderIntents(s: State, now: number): PushIntent[] {
  const midnight = Date.parse(s.settings.eventDate + 'T00:00:00+08:00');
  if (!Number.isFinite(midnight) || eventEnded(s)) return [];
  const result: PushIntent[] = [];
  for (const t of [...seed.tasks, ...s.extra]) {
    const a = seed.activities.find(a => a.id === t.activity);
    if (!a || t.scope === '每桌' || s.completed.includes(a.id) || resolved(s, t)) continue;
    const minute = reminderMinute(s,t)!;
    const dueAt = midnight + minute * 60000;
    // Do not replay yesterday's reminders or flood a phone when the server resumes.
    const expiresAt = Math.min(dueAt + 15 * 60000, midnight + Math.max(minute + 1, fend(s, a)) * 60000);
    if (expiresAt <= now) continue;
    const extra = s.extra.find(x => x.id === t.id);
    const names = extra ? extra.assignees.filter(n => extraPending(s, t.id, n)) : taskRecipients(s, t);
    const version = [s.settings.eventDate, minute, s.versions['assignment:' + t.id] || 0,
      s.versions['task:' + t.id] || 0, s.versions['extra:' + t.id] || 0].join(':');
    for (const person of names) if (active(s, person)) result.push({
      key: `reminder:${t.id}:${person}:${version}`, kind: 'reminder', target: t.id,
      person, version, dueAt, expiresAt,
    });
  }
  return result;
}

export function intentValid(s: State, i: PushIntent, now: number): boolean {
  if (!active(s, i.person) || eventEnded(s) || i.expiresAt <= now) return false;
  switch (i.kind) {
    case 'test': return true;
    case 'notice': return s.messages.some(m => m.id === i.target && m.type === 'notice' && !m.withdrawn &&
      (m.pushTargets ?? m.targets)?.includes(i.person) && !m.acks?.includes(i.person) &&
      (m.targets?.includes(i.person) || !s.noticeRead[i.person]?.includes(m.id)));
    case 'mention': return s.messages.some(m => m.id === i.target && m.mentions.includes(i.person) &&
      (!m.audience || m.audience.includes(i.person)) && !(s.seen[i.person] || []).includes(m.id));
    case 'assignment': {
      if (s.extra.some(t => t.id === i.target)) return extraPending(s, i.target, i.person) &&
        i.version === String(s.versions['extra:' + i.target] || 0);
      const t = seed.tasks.find(t => t.id === i.target);
      return !!t && !resolved(s, t) && taskRecipients(s, t).includes(i.person) &&
        i.version === String(s.versions['assignment:' + i.target] || 0);
    }
    case 'urgent': {
      const x = s.issues.find(x => x.id === i.target);
      return !!x && x.state !== 'resolved' && x.priority === 'urgent' &&
        !!(s.people.find(p => p.name === i.person)?.admin || x.by === i.person || x.assignee === i.person);
    }
    case 'schedule': return !s.completed.includes(i.target) && i.version === String(s.versions.schedule || 0);
    case 'reminder': return reminderIntents(s, now).some(r => r.key === i.key);
  }
}

// Opening a notification rechecks CURRENT visibility, separately from whether it
// is still worth sending (e.g. an already-read notice may still be opened).
export function targetVisible(s: State, i: PushIntent, name: string): boolean {
  const p = s.people.find(p => p.name === name && !p.disabled);
  if (!p || i.person !== name) return false;
  if (i.kind === 'test' || i.kind === 'schedule') return true;
  if (i.kind === 'notice' || i.kind === 'mention') return s.messages.some(m => m.id === i.target && (!m.audience || m.audience.includes(name)));
  if (i.kind === 'urgent') return s.issues.some(x => x.id === i.target && (p.admin || x.by === name || x.assignee === name || x.participants?.includes(name)));
  const extra = s.extra.find(t => t.id === i.target);
  return extra ? !!(p.admin || extra.createdBy === name || extra.assignees.includes(name)) : seed.tasks.some(t => t.id === i.target);
}

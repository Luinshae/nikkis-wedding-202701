import type { Seed, State } from "../shared/model.js";
import raw from "../../seed/event.json" with { type: "json" };
export const seed = raw as Seed;
export function initialState(mode: string): State {
  const state: State = {
    revision: 0,
    versions: {},
    current: "P01",
    started: false,
    completed: [],
    hold: false,
    offsets: {},
    endOffsets: {},
    actualStarts: {},
    actualEnds: {},
    taskState: {},
    taskNotes: {},
    overrides: {},unitDone:{},tableNames:{},
    extra: [],
    guests: [],
    issues: [],
    messages: [],
    tables: [],
    seen: {},
    noticeRead: {},
    logs: [],
    people: structuredClone(seed.people),
    resourceEdits: {},
    settings: {
      eventDate: "",
      timezone: "Asia/Taipei",
      venue: "",
      gameRules: "",
      gameMinutes: 8,
      confirmed: false,
    },
    trainingClock: 745,
  };
  if (mode === "training") {
    state.current = "L07";
    state.started = true;
    state.completed = seed.activities
      .slice(
        0,
        seed.activities.findIndex((a) => a.id === "L07"),
      )
      .map((a) => a.id);
    state.actualStarts = { L07: 722 };
    for (const t of seed.tasks.filter(
      (t) => t.type === "勾選" && t.scope !== "每桌",
    ))
      if (
        state.completed.includes(t.activity) ||
        (t.activity === "L08" &&
          t.when === "開始前" &&
          !t.name.includes("饅頭") &&
          !t.name.includes("寶寶"))
      )
        state.taskState[t.id] = "done";
    const names = [
      "陳小姐",
      "林先生",
      "張小姐",
      "王先生",
      "李小姐",
      "黃先生",
      "許小姐",
      "吳先生",
      "鄭小姐",
      "周先生",
      "郭小姐",
      "何先生",
    ];
    for (const [j, session] of (["午宴", "晚宴"] as const).entries())
      names.forEach((name, i) =>
        state.guests.push({
          id: `demo-${j}-${i}`,
          name,
          session,
          table: Math.floor(i / 3) + 1,
          count: 1,
          arrived: j === 0 && i < 7,
          at: j === 0 && i < 7 ? `11:${String(2 + i).padStart(2, "0")}` : "",
          by: j === 0 && i < 7 ? "資頤（演練）" : "",
        }),
      );
    state.tables = Array.from({ length: 4 }, (_, i) => ({
      n: i + 1,
      ready: i === 0,
      done: false,
    }));
    state.issues = [
      {
        id: "issue1",
        activity: "L08",
        title: "饅頭需要再休息一下",
        body: "示範：等待家人確認寶寶狀況。",
        by: "曉萍",
        assignee: "姵吟",
        task: "L08-C02",
        priority: "urgent",
        state: "open",
        notes: [],
      },
      {
        id: "issue2",
        activity: "D08",
        title: "晚宴遊戲道具待補齊",
        body: "示範：請在晚宴前確認。",
        by: "婕儀",
        assignee: "婕儀",
        task: "T05-C02",
        priority: "later",
        state: "open",
        notes: [],
      },
    ];
    state.messages = [
      {
        id: "m0",
        by: "小綠",
        text: "請各組準備下一個抓周環節。",
        time: "12:21",
        at: "",
        type: "chat",
        mentions: [],
      },
      {
        id: "n1",
        by: "姵吟",
        text: "請各組確認抓周準備狀況，開始時間以最新流程為準。",
        time: "12:23",
        at: "",
        type: "notice",
        mentions: [],
        targets: seed.people
          .filter((p) => p.name !== "姵吟")
          .map((p) => p.name),
        acks: ["靖翔", "黃囍"],
        ackTimes: { 靖翔: "12:24", 黃囍: "12:24" },
        demo: true,
      },
      {
        id: "m2",
        by: "婕儀",
        text: "@靖翔 可以再確認一下抓周道具的位置嗎？",
        time: "12:24",
        at: "",
        type: "chat",
        mentions: ["靖翔"],
      },
    ];
    state.noticeRead = { KOKO: ["n1"], 靖翔: ["n1"], 黃囍: ["n1"] };
  }
  return state;
}

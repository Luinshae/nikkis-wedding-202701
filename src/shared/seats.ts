// 場地座位：[代號, 座位數, 位置]。順序就是逐桌遊戲的編號（1 起算），不要調換。
export const SEATS:[string,number,string][]=[["t8",8,"左上"],["tA",6,"上中"],["tB",6,"右上"],["t4",4,"左側"],["t18",18,"中間長桌"],["tC",6,"右側上"],["tD",6,"右側下"],["tE",6,"前排左"],["tF",6,"前排中"],["tG",6,"前排右"]];
export const COUPLE_SEAT:Record<string,string>={"午宴":"tF","晚宴":"t18"};
export const seatPos=(id?:string)=>SEATS.find(s=>s[0]===id)?.[2]||"";
export const isSeat=(id:string)=>SEATS.some(s=>s[0]===id);

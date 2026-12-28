// Shared GAS and rehearsal presentation. Keep original action nodes, role checks and modal handlers.
const journalRender=render;
render=function(){
  journalRender();
  const main=el('main'),shell=main?.closest('.app');
  if(!shell)return;
  const enabled=!!(person&&(appConfig?.gas||(appConfig?.mode==='training'&&appConfig.pushIsolated)));
  shell.classList.toggle('journal',enabled);
  if(!enabled)return;
  const context=main.querySelector('.home-context');
  if(!context)return;
  const progress=context.querySelector('.live-progress');
  if(!progress)return;
  const heading=context.querySelector('h2');
  const hero=document.createElement('div');
  hero.className='journal-hero';
  context.prepend(hero);
  const time=heading.nextElementSibling;
  hero.append(context.querySelector('.context-title'),heading,time,progress);
  const nextBlock=context.querySelector('.context-next');
  const countdown=el('liveNext');
  if(countdown&&nextBlock){
    const line=document.createElement('div');
    line.className='journal-next';
    const label=document.createElement('b');
    label.textContent=nextBlock.querySelector('h3').textContent;
    line.append(label,countdown);
    hero.append(line);
  }
  if(readGuest()){
    const count=guestCount(curr().phase==='晚宴'?'晚宴':'午宴');
    const guests=document.createElement('small');
    guests.textContent='已到場 '+count.arrived+' / '+count.total+' 人';
    progress.querySelector('.row').append(guests);
  }
  const personal=context.querySelector('.live-personal');
  if(personal&& !person.admin && !el('rehearsalGate'))hero.after(personal);
  const prep=el('prepDetail');
  if(prep&&!el('rehearsalGate')&&state.prepExpanded?.[person.name]===undefined)prep.open=true;
};

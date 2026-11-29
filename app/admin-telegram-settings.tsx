"use client";
// Admin → Поддержка: the bot's template library (edited by support) and the AI replies switch (primary operator only).
// Russian only, like Admin → Система. Data: GET/POST /api/operations/telegram {settings}.
import {useEffect,useState} from 'react';
import {Bot,Plus,Trash2} from 'lucide-react';
import {toast} from '@/lib/market/toast';
import {categoryLabels,placeholders,templateCategories,type SupportTemplate,type TemplateCategory} from '@/lib/market/telegram-templates';
import type {AiMode} from '@/lib/market/ai-replies';

type Usage={requests:number;failures:number;skipped:number;inputTokens:number;outputTokens:number;cacheReadTokens:number;cacheWriteTokens:number;costMicros:number};
type Settings={templates:SupportTemplate[];custom:boolean;usage:Record<string,number>;canManageAi:boolean;
  ai:{available:boolean;model:string|null;settings:{mode:AiMode;dailyCapUsd:number};today:Usage}};

async function send(body?:object):Promise<Settings> {
  const response=await fetch('/api/operations/telegram'+(body?'':'?settings=1'),body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
  const data=await response.json().catch(()=>({})) as Settings&{error?:string};
  if(!response.ok)throw new Error(data.error??'Не удалось сохранить.');
  return data;
}
const dollars=(micros:number)=>'$'+(micros/1_000_000).toFixed(micros<10_000?4:2);
const number=(value:number)=>new Intl.NumberFormat('ru-RU').format(value);
const modeCopy:Record<AiMode,{title:string;text:string}>={
  off:{title:'Выключено',text:'Бот работает как раньше: отвечает только оператор.'},
  draft:{title:'Черновик для оператора',text:'На каждое сообщение клиента ИИ готовит короткий черновик. Оператор отправляет его, правит или пишет своими словами.'},
  auto:{title:'Автоответ на простые вопросы',text:'ИИ сам отвечает на простые вопросы с пометкой «Ассистент Atlas». Деньги, возвраты, паспорт, жалобы и всё, в чём он не уверен, сразу уходят оператору с черновиком.'},
};

/** Today's AI spending for Admin → Система (hidden while AI is not connected). */
export function AiUsageCard() {
  const [data,setData]=useState<Settings['ai']|null>(null);
  useEffect(()=>{send().then(next=>setData(next.ai)).catch(()=>setData(null))},[]);
  if(!data?.available)return null;
  return <article><Bot/><span>ИИ-ответы сегодня</span><strong>{dollars(data.today.costMicros)}</strong>
    <small>{modeCopy[data.settings.mode].title} · {number(data.today.requests)} запросов · {number(data.today.inputTokens+data.today.cacheReadTokens+data.today.cacheWriteTokens)} / {number(data.today.outputTokens)} токенов · лимит ${data.settings.dailyCapUsd}</small></article>;
}

export function AdminTelegramSettings() {
  const [data,setData]=useState<Settings|null>(null),[draft,setDraft]=useState<SupportTemplate[]>([]),[busy,setBusy]=useState(false);
  const [mode,setMode]=useState<AiMode>('off'),[cap,setCap]=useState(5);
  function accept(next:Settings){setData(next);setDraft(next.templates);setMode(next.ai.settings.mode);setCap(next.ai.settings.dailyCapUsd)}
  useEffect(()=>{send().then(accept).catch(error=>toast.error((error as Error).message))},[]);
  async function save(body:object,done:string){setBusy(true);try{accept(await send({settings:body}));toast.success(done)}catch(error){toast.error((error as Error).message)}finally{setBusy(false)}}
  const edit=(index:number,change:(item:SupportTemplate)=>SupportTemplate)=>setDraft(list=>list.map((item,at)=>at===index?change(item):item));
  const add=(category:TemplateCategory)=>setDraft(list=>[...list,{id:'own-'+Date.now().toString(36).slice(-8),category,label:{ru:'Новый',uz:'Yangi',en:'New'},text:{ru:'Текст',uz:'Matn',en:'Text'}}]);
  if(!data)return null;
  const dirty=JSON.stringify(draft)!==JSON.stringify(data.templates);
  return <section className="surface admin-section admin-telegram-settings">
    <div className="admin-section-head"><div><h2>Бот: шаблоны и ИИ</h2><p>Шаблоны видны оператору в боте и в переписке на сайте. Подстановки {placeholders.map(key=>'{'+key+'}').join(' ')} заполняются из заказа клиента.</p></div></div>
    {data.canManageAi&&<fieldset className="admin-ai">
      <legend>ИИ-ответы</legend>
      {!data.ai.available?<p className="micro">ИИ не подключён: на сервере не задан ANTHROPIC_API_KEY. Бот работает как обычно.</p>:<>
        {(Object.keys(modeCopy) as AiMode[]).map(value=><label key={value} className="field-inline"><input type="radio" name="ai-mode" checked={mode===value} onChange={()=>setMode(value)}/> <b>{modeCopy[value].title}</b> — {modeCopy[value].text}</label>)}
        <label className="field"><span>Лимит расходов в день, $</span><input type="number" min={0.5} max={200} step={0.5} value={cap} onChange={event=>setCap(Number(event.target.value))}/></label>
        <p className="micro">Модель {data.ai.model}. Сегодня: {number(data.ai.today.requests)} запросов, {number(data.ai.today.failures)} ошибок, {number(data.ai.today.skipped)} пропущено по лимитам, {dollars(data.ai.today.costMicros)}. Паспорт, ПИНФЛ, номера карт и полный телефон в ИИ не передаются. Если включаете ИИ, укажите Anthropic обработчиком данных в политике конфиденциальности.</p>
        <button type="button" className="btn primary" disabled={busy||(mode===data.ai.settings.mode&&cap===data.ai.settings.dailyCapUsd)} onClick={()=>void save({ai:{mode,dailyCapUsd:cap}},'Настройки ИИ сохранены.')}>Сохранить ИИ</button>
      </>}
    </fieldset>}
    <div className="admin-templates">
      {templateCategories.map(category=>{
        const items=draft.map((item,index)=>({item,index})).filter(entry=>entry.item.category===category);
        return <details key={category}><summary>{categoryLabels[category].ru} · {items.length}</summary>
          {items.map(({item,index})=><div key={item.id} className="admin-template">
            <div className="admin-template-head"><code>{item.id}</code><small>использован {data.usage[item.id]??0} раз</small>
              <button type="button" className="btn secondary" aria-label="Удалить шаблон" onClick={()=>setDraft(list=>list.filter((_,at)=>at!==index))}><Trash2 size={16} aria-hidden="true"/></button></div>
            {(['ru','uz','en'] as const).map(lang=><div key={lang} className="admin-template-lang">
              <label className="field"><span>Кнопка · {lang}</span><input maxLength={24} value={item.label[lang]} onChange={event=>edit(index,current=>({...current,label:{...current.label,[lang]:event.target.value}}))}/></label>
              <label className="field"><span>Текст · {lang}</span><textarea maxLength={1200} rows={2} value={item.text[lang]} onChange={event=>edit(index,current=>({...current,text:{...current.text,[lang]:event.target.value}}))}/></label>
            </div>)}
          </div>)}
          <button type="button" className="btn secondary" onClick={()=>add(category)}><Plus size={16} aria-hidden="true"/>Добавить шаблон</button>
        </details>;
      })}
    </div>
    <div className="admin-system-actions">
      <button type="button" className="btn primary" disabled={busy||!dirty} onClick={()=>void save({templates:draft},'Шаблоны сохранены.')}>Сохранить шаблоны</button>
      {data.custom&&<button type="button" className="btn secondary" disabled={busy} onClick={()=>{if(window.confirm('Вернуть стандартные шаблоны? Ваши правки удалятся.'))void save({templates:null},'Стандартные шаблоны восстановлены.')}}>Вернуть стандартные</button>}
    </div>
  </section>;
}

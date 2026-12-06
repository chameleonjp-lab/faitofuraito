import { CANONICAL_GAME_URL, shareOnX } from './sharing';

type Metric = { label: string; value: string };
type FlightCard = {
  lang: string; title: string; eyebrow: string; heading: string;
  mode: string; score: string; scoreUnit: string; reason: string;
  breakdownLabel: string; points: Metric[]; stats: Metric[];
};
type FlightImageShareOutcome = Awaited<ReturnType<typeof shareOnX>> | 'shared' | 'cancelled' | 'image-manual';

const words: Record<string, readonly [string,string,string,string,string]> = {
  ja: ['結果画像を保存','Xの投稿画面を開く','画像を準備中です。','保存した画像をXの投稿に添付できます。','画像を作成できませんでした。本文は共有できます。'],
  en: ['Save result image','Open X composer','Preparing the result image…','Attach the saved image to your post on X.','Image unavailable. You can still share the text.'],
  es: ['Guardar imagen','Abrir publicación en X','Preparando la imagen…','Adjunta la imagen guardada en X.','Imagen no disponible. Puedes compartir el texto.'],
  'pt-BR': ['Salvar imagem','Abrir publicação no X','Preparando a imagem…','Anexe a imagem salva no X.','Imagem indisponível. Você pode compartilhar o texto.'],
  'zh-Hans': ['保存结果图片','打开 X 发布页','正在准备图片…','可在 X 中附上已保存的图片。','无法生成图片，仍可分享文字。'],
  fr: ['Enregistrer l’image','Ouvrir l’éditeur de X','Préparation de l’image…','Joignez l’image enregistrée à votre publication sur X.','Image indisponible. Le texte peut être partagé.'],
  de: ['Ergebnisbild speichern','X-Beitrag öffnen','Bild wird vorbereitet…','Gespeichertes Bild auf X anhängen.','Bild nicht verfügbar. Text kann geteilt werden.'],
  ko: ['결과 이미지 저장','X 작성 화면 열기','이미지 준비 중…','저장한 이미지를 X에 첨부하세요.','이미지를 만들 수 없지만 텍스트는 공유할 수 있습니다.'],
  ru: ['Сохранить изображение','Открыть редактор X','Подготовка изображения…','Прикрепите сохранённое изображение в X.','Изображение недоступно. Текст можно отправить.'],
  it: ['Salva immagine','Apri pubblicazione su X','Preparazione immagine…','Allega l’immagine salvata al tuo post.','Immagine non disponibile. Puoi condividere il testo.'],
  'zh-Hant': ['儲存結果圖片','開啟 X 發文頁面','正在準備圖片…','可在 X 中附加已儲存的圖片。','無法產生圖片，仍可分享文字。'],
  id: ['Simpan gambar hasil','Buka kiriman X','Menyiapkan gambar…','Lampirkan gambar yang disimpan di X.','Gambar tak tersedia. Teks masih bisa dibagikan.'],
  tr: ['Sonuç görselini kaydet','X gönderisini aç','Görsel hazırlanıyor…','Kayıtlı görseli X’te gönderiye ekleyin.','Görsel kullanılamıyor. Metni paylaşabilirsiniz.'],
  vi: ['Lưu ảnh kết quả','Mở trình soạn trên X','Đang chuẩn bị ảnh…','Đính kèm ảnh đã lưu trên X.','Không có ảnh. Bạn vẫn có thể chia sẻ văn bản.'],
  th: ['บันทึกรูปผลลัพธ์','เปิดหน้าเขียนโพสต์บน X','กำลังเตรียมรูปภาพ…','แนบภาพที่บันทึกไว้กับโพสต์บน X','สร้างภาพไม่ได้ แต่ยังแชร์ข้อความได้']
};

// Draw the existing left-aligned flight record, not a composite of the player or leaderboard.
function draw(data: FlightCard): HTMLCanvasElement {
  const canvas = document.createElement('canvas'); canvas.width = 960;
  const c = canvas.getContext('2d');
  if (!c) throw Error('Canvas unavailable');
  const serif = '"Hiragino Mincho ProN", "Noto Serif CJK JP", Georgia, serif';
  const sans = 'system-ui, "Noto Sans CJK JP", sans-serif';
  const gold = '#e6cea0', muted = '#c9d9d5', light = '#e7eee9';
  type Ink = {text:string; x:number; y:number; font:string; color:string; align:CanvasTextAlign};
  const text: Ink[] = [];
  const rules: number[] = [];
  const byWord = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(data.lang,{granularity:'word'}) : null;
  const byGlyph = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(data.lang,{granularity:'grapheme'}) : null;
  const pieces = (s:string,segmenter:Intl.Segmenter|null) => segmenter ? [...segmenter.segment(s)].map(x=>x.segment) : Array.from(s);
  function add(value:string, x:number, top:number, width:number, size:number, weight:number, color:string,
    align: CanvasTextAlign='left', family=sans, fit=false):number {
    const font = (px:number) => `${weight} ${px}px ${family}`;
    c!.font = font(size);
    if(fit && c!.measureText(value).width > width) size=Math.max(26,Math.floor(size*width/c!.measureText(value).width));
    c!.font = font(size);
    const tokens=(byWord ? pieces(value,byWord) : value.split(/(\s+)/u))
      .flatMap(p=>c!.measureText(p).width>width?pieces(p,byGlyph):[p]);
    let line='';
    const push=(t:string)=>{
      if(!t.trim())return;
      text.push({text:t.trimEnd(),x,y:top,font:font(size),color,align});
      top+=Math.ceil(size*1.38);
    };
    for(const p of tokens){
      if(line&&c!.measureText(line+p).width>width){push(line);line=p.trimStart();}
      else line+=line?p:p.trimStart();
    }
    push(line);return top;
  }
  let y=78;
  y=add(data.eyebrow,84,y,790,22,650,gold)+6;
  y=add(data.title,84,y,790,55,680,light,'left',serif)+10;
  y=add(data.heading,84,y,790,37,540,light,'left',serif)+8;
  y=add(data.mode,84,y,790,29,650,gold)+16;
  c.font=`380 94px ${sans}`;
  const scoreSize=Math.min(94,Math.max(28,Math.floor(94*600/Math.max(1,c.measureText(data.score).width))));
  c.font=`380 ${scoreSize}px ${sans}`;
  const unitStart=84+Math.min(600,Math.ceil(c.measureText(data.score).width))+16;
  const scoreY=add(data.score,84,y,600,scoreSize,380,gold,'left',sans,true);
  const unitY=add(data.scoreUnit,unitStart,y+Math.round(scoreSize*.59),874-unitStart,Math.min(35,scoreSize-3),560,gold);
  y=Math.max(scoreY,unitY)+2;

  y=add(data.reason,84,y,790,31,550,light)+15;
  rules.push(y);y+=24;
  y=add(data.breakdownLabel,84,y,790,28,720,gold)+13;
  const boardTop=y;
  y+=19;
  const point=(item:Metric,left:number,right:number,max:number,start:number)=>{
    const end=add(item.label,left,start,Math.floor(max*.52),25,550,muted);
    return Math.max(end,add(item.value,right,start,Math.floor(max*.44),26,740,light,'right',sans,true));
  };
  for(let i=0;i<data.points.length;i+=2){
    y=Math.max(point(data.points[i],107,455,348,y),point(data.points[i+1],504,854,350,y))+12;
  }
  const boardBottom=y+7; y=boardBottom+41;
  for(const {label,value} of data.stats){
    const start=y;
    y=Math.max(add(label,84,start,350,28,550,muted),add(value,874,start,418,30,760,light,'right',sans,true))+18;
    rules.push(y-9);y+=6;
  }
  canvas.height=y+58;
  const bg=c.createLinearGradient(0,0,960,canvas.height);bg.addColorStop(0,'#0b2836');bg.addColorStop(1,'#061820');
  c.fillStyle=bg;c.fillRect(0,0,960,canvas.height);
  c.fillStyle='#15343a';c.strokeStyle='#849e93';c.lineWidth=2;
  c.beginPath();c.roundRect(36,30,888,canvas.height-60,15);c.fill();c.stroke();
  c.fillStyle='#071c28';c.strokeStyle='#627e72';
  c.beginPath();c.roundRect(84,boardTop,790,boardBottom-boardTop,7);c.fill();c.stroke();
  c.strokeStyle='#709185';c.lineWidth=1;
  for(const p of rules){c.beginPath();c.moveTo(84,p);c.lineTo(874,p);c.stroke();}
  c.textBaseline='top';
  for(const a of text){c.font=a.font;c.fillStyle=a.color;c.textAlign=a.align;c.fillText(a.text,a.x,a.y);}
  return canvas;
}
const text = (root: HTMLElement, selector:string):string => root.querySelector(selector)?.textContent?.trim() ?? '';
function fromResult(root:HTMLElement,title:string):FlightCard {
  const metric=(id:string,label:string)=>{
    const value=root.querySelector(id);
    return {label:value?.parentElement?.querySelector(label)?.textContent?.trim()??'',value:value?.textContent?.trim()??''};
  };
  return {
    lang:document.documentElement.lang||'ja',title,eyebrow:text(root,'.result-heading .eyebrow'),
    heading:text(root,'#result-title'),mode:text(root,'#result-mode'),score:text(root,'#result-score'),
    scoreUnit:text(root,'.result-score > span'),reason:text(root,'#result-reason'),
    breakdownLabel:root.querySelector('.score-breakdown')?.getAttribute('aria-label')??'',
    points:['#result-kill-points','#result-ammo-points','#result-loop-points','#result-penalty-points'].map(id=>metric(id,'span')),
    stats:['#result-kills','#result-shots','#result-loops','#result-damage','#result-time'].map(id=>metric(id,'dt'))
  };
}

export function createFlightImageSharing(root: HTMLElement) {
  const area = root.querySelector<HTMLElement>('#result-image-actions')!;
  const save = area.querySelector<HTMLAnchorElement>('[download]')!;
  const compose = area.querySelector<HTMLAnchorElement>('[target="_blank"]')!;
  const status = area.querySelector<HTMLElement>('[role="status"]')!;
  type Image = { href:string; file:File|null; failed:boolean; title:string; body:string; labels:readonly string[] };
  let live:Image|null = null;
  const update=(image:Image)=>{
    if(live!==image || root.hidden)return;
    save.hidden=!image.href;
    status.textContent=image.href?image.labels[3]:image.failed?image.labels[4]:image.labels[2];
    area.hidden=false;
  };
  function clear(){
    if(live?.href)URL.revokeObjectURL(live.href);
    live=null;area.hidden=true;save.hidden=true;save.removeAttribute('href');compose.removeAttribute('href');status.textContent='';
  }
  function prepare(title:string,body:string){
    clear();
    const data=fromResult(root,title);
    const image:Image={href:'',file:null,failed:false,title,body,labels:words[data.lang]??words.en};
    live=image;
    save.textContent=image.labels[0];compose.textContent=image.labels[1];
    compose.href='https://x.com/intent/post?'+new URLSearchParams({text:body});
    const fail=()=>{if(live===image){image.failed=true;if(!area.hidden)update(image);}};
    const create=()=>{
      if(live!==image)return;
      try{
        draw(data).toBlob(blob=>{
          if(live!==image)return;
          if(!blob)return fail();
          try{
            image.href=URL.createObjectURL(blob);save.href=image.href;
            if(typeof File==='function')image.file=new File([blob],save.download,{type:'image/png'});
            if(!area.hidden)update(image);
          }catch{fail();}
        },'image/png');
      }catch{fail();}
    };
    if(document.fonts?.status==='loading')document.fonts.ready.then(create,create);
    else create();
  }
  async function share(body:string):Promise<FlightImageShareOutcome>{
    const image=live;
    if(!image || root.hidden)return 'image-manual';
    const payload:ShareData={
      title:image.title,files:image.file?[image.file]:[],
      text:image.body.split('\n').filter(line=>line!==CANONICAL_GAME_URL).join('\n').trimEnd(),
      url:CANONICAL_GAME_URL
    };
    let supported=false;
    try{supported=!!image.file&&typeof navigator.share==='function'&& navigator.canShare?.({files:payload.files})===true&&navigator.canShare(payload)===true;}catch{}
    if(!supported){
      update(image);
      // Existing non-native X action is synchronous before it yields; keep the click's activation.
      if(image.href){save.click();return shareOnX(body);}
      if(image.failed || typeof navigator.share!=='function' || typeof navigator.canShare!=='function')return shareOnX(body);
      return 'image-manual';
    }
    try{await navigator.share(payload);return 'shared';}
    catch(error){
      if(error && typeof error==='object' && 'name' in error && error.name==='AbortError')return 'cancelled';
      update(image);return 'image-manual';
    }
  }
  return { prepare,clear,share };
}

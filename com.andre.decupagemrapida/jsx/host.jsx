// ExtendScript (ES3) nao tem JSON nativo em todo Premiere -> polyfill (causa EvalScript error)
if(typeof JSON==="undefined"){JSON={stringify:function(o){if(o===null)return"null";var t=typeof o;if(t==="number"||t==="boolean")return String(o);if(t==="string")return '"'+o.replace(/\\/g,"\\\\").replace(/"/g,'\\"').replace(/\n/g,"\\n")+'"';if(o instanceof Array){var a=[];for(var i=0;i<o.length;i++)a.push(JSON.stringify(o[i]));return"["+a.join(",")+"]";}var p=[];for(var k in o)if(o.hasOwnProperty(k))p.push(JSON.stringify(k)+":"+JSON.stringify(o[k]));return"{"+p.join(",")+"}";}};}

// Decupagem Rapida - host ExtendScript (roda LOCAL dentro do Premiere)
// DECUPAGEM COMPLETA: respiro+tremida inicio/fim/interna+inutilizavel fora; orbital/fade/fake drone fica. Razor nas bordas + ripple delete do trecho, todas as trilhas,
// ranges em ordem reversa (offset nao desloca). Chamado em lotes pelo painel
// para o corte ficar VISIVEL na timeline e o preview atualizar entre lotes.
function drFps(seq){
  try{var s=seq.getSettings(); if(s&&s.videoFrameRate&&s.videoFrameRate.seconds) return Math.round(1/s.videoFrameRate.seconds);}catch(e){}
  return 24;
}
function drTC(sec,fps){
  var f=Math.round(sec*fps); var fr=f%fps; var s=Math.floor(f/fps)%60;
  var m=Math.floor(f/(fps*60))%60; var h=Math.floor(f/(fps*3600));
  function p(n){return (n<10?'0':'')+n;}
  return p(h)+':'+p(m)+':'+p(s)+':'+p(fr);
}
function drInfo(){try{
  var seq=app.project.activeSequence;
  if(!seq) return JSON.stringify({erro:'Nenhuma sequencia ativa'});
  var out={sequencia:seq.name,fps:drFps(seq),video:[],audio:[],duracao:0};
  var i,t;
  for(i=0;i<seq.videoTracks.numTracks;i++){t=seq.videoTracks[i];
    out.video.push({nome:t.name,clipes:t.clips.numItems});
    if(t.clips.numItems>0){var e=t.clips[t.clips.numItems-1].end.seconds; if(e>out.duracao)out.duracao=e;}}
  for(i=0;i<seq.audioTracks.numTracks;i++){t=seq.audioTracks[i];
    out.audio.push({nome:t.name,clipes:t.clips.numItems});}
  return JSON.stringify(out);
}catch(e){return JSON.stringify({erro:'drInfo: '+e});}}
// Lista clipes c/ caminho do arquivo p/ leitura local (ffmpeg) no painel
function drClipes(){
  var seq=app.project.activeSequence; if(!seq) return '[]';
  var out=[],i,j,t,c;
  for(i=0;i<seq.videoTracks.numTracks;i++){t=seq.videoTracks[i];
    for(j=0;j<t.clips.numItems;j++){c=t.clips[j];
      var path=''; try{path=c.projectItem.getMediaPath();}catch(e){}
      var proxy=''; // TURBO: proxy do Premiere p/ leitura leve, se existir
      try{if(c.projectItem.hasProxy&&c.projectItem.hasProxy())proxy=c.projectItem.getProxyPath();}catch(e){}
      if(!proxy){try{proxy=c.projectItem.getProxyPath()||'';}catch(e2){}}
      out.push({nome:c.name,trilha:i,inicio:c.start.seconds,fim:c.end.seconds,
        inP:c.inPoint.seconds,outP:c.outPoint.seconds,caminho:path,proxy:proxy});}}
  return JSON.stringify(out);
}
// Um lote de ranges [{start,end,clip}] em ordem REVERSA. Retorna progresso.
function drCortarLote(rangesJson){
  var ranges=eval('('+rangesJson+')');
  var seq=app.project.activeSequence;
  if(!seq) return JSON.stringify({erro:'Nenhuma sequencia ativa'});
  // Sync lock em todas as trilhas: ripple puxa CAM1/2/3 juntas (blocos sequenciais)
  var grupos0=[seq.videoTracks,seq.audioTracks];
  for(var g0=0;g0<2;g0++)for(var i0=0;i0<grupos0[g0].numTracks;i0++){
    try{grupos0[g0][i0].setSyncLock(true);}catch(e){}
    try{qe.project.getActiveSequence();}catch(e){}
  }
  app.enableQE();
  var qeSeq=qe.project.getActiveSequence();
  var fps=drFps(seq), feitos=0, removidos=0, ultimo='';
  for(var r=0;r<ranges.length;r++){
    var ini=ranges[r].start, fim=ranges[r].end; ultimo=ranges[r].clip||'';
    // razor nas duas bordas, todas as trilhas de uma vez (QE)
    qeSeq.razor(drTC(fim,fps));
    qeSeq.razor(drTC(ini,fps));
    // apaga (ripple) o trecho em cada trilha video+audio: sync preservado
    var grupos=[seq.videoTracks,seq.audioTracks];
    for(var g=0;g<2;g++){
      for(var i=0;i<grupos[g].numTracks;i++){
        var t=grupos[g][i];
        for(var j=t.clips.numItems-1;j>=0;j--){
          var c=t.clips[j];
          if(c.start.seconds>=ini-0.02 && c.end.seconds<=fim+0.02 && c.end.seconds>c.start.seconds){
            c.remove(true,true); removidos++;
          }
        }
      }
    }
    feitos++;
  }
  var dur=0;
  for(var i2=0;i2<seq.videoTracks.numTracks;i2++){var t2=seq.videoTracks[i2];
    if(t2.clips.numItems>0){var e2=t2.clips[t2.clips.numItems-1].end.seconds; if(e2>dur)dur=e2;}}
  return JSON.stringify({feitos:feitos,removidos:removidos,ultimo:ultimo,duracao:dur});
}

// Marcadores b-roll/gancho na sequencia (separados, visiveis)
function drMarcadores(json){
  var lista=eval('('+json+')');var seq=app.project.activeSequence;
  if(!seq)return JSON.stringify({erro:'sem sequencia'});
  var n=0;
  for(var i=0;i<lista.length;i++){try{
    var mk=seq.markers.createMarker(lista[i].tempo);
    mk.name=lista[i].nome;mk.comments=lista[i].comentario||'';n++;
  }catch(e){}}
  return JSON.stringify({marcadores:n});
}

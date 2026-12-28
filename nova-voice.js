(function(){
  var API_BASE = (location.hostname === "aliali42526272-ops.github.io") ? "https://nova-ai-wine-tau.vercel.app" : "";
  var RTL = function(){ return document.documentElement.getAttribute("dir")==="rtl"; };
  var T = function(ar,en){ return RTL()?ar:en; };
  function ready(fn){ if(document.readyState!=="loading") fn(); else document.addEventListener("DOMContentLoaded",fn); }

  /* ---------- speech pieces ---------- */
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var synth = window.speechSynthesis || null;
  function voices(){ return synth ? (synth.getVoices()||[]) : []; }
  function arFirst(){
    var v = voices().slice();
    v.sort(function(a,b){
      var aa = /^ar/i.test(a.lang)?0:1, bb = /^ar/i.test(b.lang)?0:1;
      if(aa!==bb) return aa-bb;
      return (a.name||"").localeCompare(b.name||"");
    });
    return v;
  }
  function chosenVoice(){
    var want = null; try{ want = localStorage.getItem("nova_voice"); }catch(_){}
    var list = voices();
    if(want){ for(var i=0;i<list.length;i++){ if(list[i].voiceURI===want || list[i].name===want) return list[i]; } }
    var ar = list.filter(function(v){ return /^ar/i.test(v.lang); });
    var eg = ar.filter(function(v){ return /ar[-_]EG/i.test(v.lang); });
    return (eg[0] || ar[0] || null);
  }
  function speak(text, onEnd){
    if(!synth || !text) { if(onEnd) onEnd(); return; }
    try{ synth.cancel(); }catch(_){}
    var u = new SpeechSynthesisUtterance(text);
    var v = chosenVoice();
    if(v){ u.voice = v; u.lang = v.lang; } else { u.lang = RTL() ? "ar-EG" : "en-US"; }
    u.rate = 1; u.pitch = 1;
    if(onEnd){ u.onend = function(){ onEnd(); }; u.onerror = function(){ onEnd(); }; }
    synth.speak(u);
  }
  var _fetch = window.fetch;
  window.fetch = function(u,o){
    try{
      if(window.__novaCall && typeof u === "string" && u.indexOf("/api/chat") >= 0 && o && o.body){
        var b = JSON.parse(o.body); b.model = "auto/chat:free";
        o = Object.assign({}, o, { body: JSON.stringify(b) });
      }
    }catch(_){}
    return _fetch.call(this,u,o);
  };
  function stopSpeaking(){ try{ synth && synth.cancel(); }catch(_){} }

  ready(function(){
    var ar = RTL();
    var chat = document.getElementById("pChat");
    var row = chat ? chat.querySelector(".crow") : null;
    var runBtn = document.getElementById("runBtn");
    var promptEl = document.getElementById("prompt");

    function mk(id,label,svg,cls){
      var b=document.createElement("button");
      b.type="button"; b.id=id; b.className="vbtn "+(cls||"");
      b.setAttribute("aria-label",label); b.title=label;
      b.innerHTML=svg;
      return b;
    }
    var SVG_MIC='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
    var SVG_PHONE='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M6.5 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4.5 5.7 2 2 0 0 1 6.5 3.5Z"/></svg>';
    var SVG_PLUS='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';

    if(row && promptEl){
      var plus = mk("plusBtn", T("إضافة","Add"), SVG_PLUS, "plus");
      var mic  = mk("micBtn2", T("إدخال بالصوت","Voice input"), SVG_MIC, "mic");
      var call = mk("callBtn", T("مكالمة صوتية","Voice call"), SVG_PHONE, "call");
      row.insertBefore(plus, row.firstChild);
      row.insertBefore(mic, plus.nextSibling);
      row.insertBefore(call, mic.nextSibling);

      /* + sheet: photo, camera, files */
      var psheet=document.createElement("div");
      psheet.className="pal"; psheet.id="plusSheet";
      psheet.innerHTML='<div class="palbox"><div class="sheet-head"><span>'+T("إضافة","Add")+'</span><button class="pbtn" data-x="1">×</button></div><div class="pallist" id="plusList"></div></div>';
      document.body.appendChild(psheet);
      var plist=psheet.querySelector("#plusList");
      function item(label, sub, fn){
        var b=document.createElement("button"); b.className="menu-row mrow"; b.type="button";
        b.innerHTML='<span>'+label+'</span>'+(sub?'<span class="k">'+sub+'</span>':'');
        b.addEventListener("click", function(){ closePlus(); fn(); });
        plist.appendChild(b);
      }
      function openPlus(){ psheet.style.display="flex"; }
      function closePlus(){ psheet.style.display="none"; }
      psheet.querySelector("[data-x]").addEventListener("click", closePlus);
      psheet.addEventListener("click", function(e){ if(e.target===psheet) closePlus(); });
      plus.addEventListener("click", openPlus);

      var imgIn=document.createElement("input"); imgIn.type="file"; imgIn.accept="image/*"; imgIn.style.display="none";
      var camIn=document.createElement("input"); camIn.type="file"; camIn.accept="image/*"; camIn.capture="environment"; camIn.style.display="none";
      document.body.appendChild(imgIn); document.body.appendChild(camIn);
      item(T("صورة من الجهاز","Photo"), "", function(){ imgIn.click(); });
      item(T("الكاميرا","Camera"), "", function(){ camIn.click(); });
      item(T("ملفات","Files"), "", function(){ var i=document.getElementById("impInput"); if(i) i.click(); });
      function onPick(e){
        var f=e.target.files && e.target.files[0]; if(!f) return;
        var r=new FileReader();
        r.onload=function(){ var v=String(r.result||""); promptEl.value=(promptEl.value?promptEl.value+" ":"")+T("اعمل صفحة تعرض الصورة دي: ","Build a page that shows this image: ")+v.slice(0,64)+"…"; promptEl.focus(); };
        r.readAsDataURL(f);
      }
      imgIn.addEventListener("change", onPick); camIn.addEventListener("change", onPick);

      /* mic: dictate into the composer */
      var dictating=false, rec=null;
      function sayNoVoice(){
        var m = T("الصوت مش متاح في المتصفح ده","Voice is not available in this browser");
        if(window.NOVA_APP && NOVA_APP.toast){ NOVA_APP.toast(m); } else { alert(m); }
      }
      mic.addEventListener("click", function(){
        if(!SR){ sayNoVoice(); return; }
        if(dictating){ try{ rec && rec.stop(); }catch(_){} return; }
        rec = new SR(); rec.lang = RTL() ? "ar-EG" : "en-US"; rec.interimResults = true; rec.continuous=false;
        rec.onstart=function(){ dictating=true; mic.classList.add("on"); mic.setAttribute("data-state", T("بيسمع","listening")); };
        rec.onresult=function(e){
          var txt=""; for(var i=0;i<e.results.length;i++) txt+=e.results[i][0].transcript;
          promptEl.value = txt; promptEl.focus();
        };
        rec.onend=function(){ dictating=false; mic.classList.remove("on"); mic.removeAttribute("data-state"); };
        rec.onerror=function(ev){ dictating=false; mic.classList.remove("on"); mic.removeAttribute("data-state");
          if(ev && (ev.error === "not-allowed" || ev.error === "service-not-allowed" || ev.error === "audio-capture")){ sayNoVoice(); } };
        try{ rec.start(); }catch(_){}
      });

      /* call mode */
      var call=document.getElementById("callBtn");
      var overlay=document.createElement("div"); overlay.id="callView";
      overlay.innerHTML=
        '<div class="callwrap">'+
        '<div class="callmark">'+ (document.querySelector(".ghead .drawmark")?document.querySelector(".ghead .drawmark").outerHTML:"") +'</div>'+
        '<div class="callstate" id="callState"></div>'+
        '<div class="calllines" id="callLines"></div>'+
        '<button class="callend" id="callEnd" type="button" aria-label="'+T("إنهاء","End")+'">'+
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3.5 13.5c4.5-4 12.5-4 17 0v3l-4.5-.6v-2.2a12 12 0 0 0-8 0v2.2L3.5 16.5z"/></svg>'+
        '</button></div>';
      document.body.appendChild(overlay);
      var stateEl=overlay.querySelector("#callState"), linesEl=overlay.querySelector("#callLines"), endBtn=overlay.querySelector("#callEnd");
      var callOn=false, callRec=null, speaking=false, pending=false;

      function setState(s){ stateEl.textContent=s; stateEl.setAttribute("data-s",s); }
      function addLine(t){
        var d=document.createElement("div"); d.className="callline"; d.textContent=t;
        linesEl.appendChild(d); while(linesEl.children.length>3) linesEl.removeChild(linesEl.firstChild);
      }
      function lastAgentText(){
        var msgs=document.getElementById("msgs"); if(!msgs) return "";
        var nodes=[...msgs.children].filter(function(n){ return n.getBoundingClientRect().height>0; });
        for(var i=nodes.length-1;i>=0;i--){ if(!nodes[i].classList.contains("me")) return (nodes[i].innerText||"").trim(); }
        return "";
      }
      function listen(){
        if(!callOn || speaking || pending) return;
        if(!SR){ setState(T("الإدخال بالصوت مش متاح","Voice input is not available")); return; }
        callRec = new SR(); callRec.lang = RTL()?"ar-EG":"en-US"; callRec.interimResults=false; callRec.continuous=false;
        setState(T("بيسمع…","Listening…"));
        callRec.onresult=function(e){ var t=(e.results[0] && e.results[0][0].transcript||"").trim(); if(t) turn(t); };
        callRec.onend=function(){ if(callOn && !pending && !speaking) setTimeout(listen, 260); };
        callRec.onerror=function(){
          if(!callOn || pending || speaking) return;
          window.__novaErr=(window.__novaErr||0)+1;
          if(window.__novaErr>=3){ setState(T("الميكروفون مش متاح","Microphone not available")); return; }
          setTimeout(listen, 700);
        };
        try{ callRec.start(); }catch(_){}
      }
      function turn(text){
        addLine(T("أنت: ","You: ")+text);
        setState(T("بيفكر…","Thinking…"));
        pending=true;
        var t0=performance.now(), spoken=0, acc="", firstAt=null, saidAny=false;
        var sys = RTL()
          ? "انت نوفا في مكالمة صوتية. رد بجملة أو جملتين قصيرتين بالعامية المصرية، من غير قوايم ولا كود."
          : "You are NOVA on a voice call. Reply in one or two short spoken sentences. No lists, no code.";
        var body = { model:"cheaperinference/beam-contributor", stream:true,
          messages:[{role:"system",content:sys},{role:"user",content:text}] };
        fetch(API_BASE + "/api/chat", { method:"POST",
          headers:{ "Content-Type":"application/json", "X-Nova-Client":"nova-web-1" },
          body: JSON.stringify(body) })
        .then(function(r){
          if(!r.body || !r.body.getReader) return r.json().then(function(j){
            var t2=(j.choices&&j.choices[0]&&j.choices[0].message&&j.choices[0].message.content)||"";
            acc=t2; flush(true);
          });
          var rd=r.body.getReader(), dec=new TextDecoder(), buf="";
          function pump(){
            return rd.read().then(function(x){
              if(x.done){ flush(true); return; }
              buf += dec.decode(x.value,{stream:true});
              var lines=buf.split("\n"); buf=lines.pop();
              lines.forEach(function(l){
                l=l.trim(); if(l.indexOf("data:")!==0) return;
                var d=l.slice(5).trim(); if(!d || d==="[DONE]") return;
                try{ var o=JSON.parse(d);
                  var delta=o.choices&&o.choices[0]&&o.choices[0].delta&&o.choices[0].delta.content;
                  if(delta){ acc+=delta; flush(false); }
                }catch(_){}
              });
              return pump();
            });
          }
          return pump();
        })
        .catch(function(){ setState(T("مش قادر أوصل","Could not connect")); pending=false; if(callOn) setTimeout(listen,1200); });

        function flush(final){
          var chunk=acc.slice(spoken);
          var m=chunk.match(/^[\s\S]*?[.!?؟\n]/);
          if(m && m[0].trim().length>1){
            spoken+=m[0].length;
            var sentence=m[0].trim();
            if(firstAt===null){ firstAt=Math.round(performance.now()-t0); window.__ttfw=firstAt; }
            saidAny=true;
            addLine(T("نوفا: ","NOVA: ")+sentence.slice(0,160));
            speaking=true; setState(T("بيتكلم…","Speaking…"));
            speak(sentence, function(){ speaking=false; });
          }
          if(final){
            var rest=acc.slice(spoken).trim();
            window.__novaTotalMs=Math.round(performance.now()-t0);
            pending=false;
            if(rest){ saidAny=true; addLine(T("نوفا: ","NOVA: ")+rest.slice(0,160)); speaking=true; setState(T("بيتكلم…","Speaking…"));
              speak(rest, function(){ speaking=false; if(callOn) listen(); }); }
            else { if(!saidAny) setState(T("مفيش رد","No reply")); if(callOn) listen(); }
          }
        }
      }
      function startCall(){
        if(!SR){ alert(T("المتصفح ده مش بيدعم المكالمات الصوتية. جرّب Chrome.","This browser does not support voice calls. Try Chrome.")); return; }
        callOn=true; overlay.classList.add("on"); document.body.classList.add("callmode");
        setState(T("بيسمع…","Listening…")); linesEl.innerHTML=""; listen();
      }
      function endCall(){
        callOn=false; speaking=false; pending=false; stopSpeaking();
        try{ callRec && callRec.stop(); }catch(_){}
        overlay.classList.remove("on"); document.body.classList.remove("callmode");
      }
      window.__novaSay = function(t){ callOn = true; overlay.classList.add("on"); turn(t); };
      call.addEventListener("click", startCall);
      endBtn.addEventListener("click", endCall);
      overlay.addEventListener("click", function(e){ if(e.target===overlay) endCall(); });
      /* barge in: talking while NOVA speaks stops the voice */
      overlay.addEventListener("touchstart", function(){ if(speaking){ stopSpeaking(); speaking=false; if(callOn) listen(); } }, {passive:true});

      /* voice picker: reachable from the drawer */
      var vsheet=document.createElement("div");
      vsheet.className="pal"; vsheet.id="voiceSheet";
      vsheet.innerHTML='<div class="palbox"><div class="sheet-head"><span>'+T("الصوت","Voice")+'</span><button class="pbtn" data-x="1">×</button></div><div class="pallist" id="voiceList"></div></div>';
      document.body.appendChild(vsheet);
      function paintVoices(){
        var list=arFirst(); var box=vsheet.querySelector("#voiceList");
        box.innerHTML="";
        if(list.length<2){
          var one=document.createElement("div"); one.className="menu-row mrow";
          one.textContent = list.length? (list[0].name+" · "+list[0].lang) : T("مفيش أصوات على الجهاز","No voices on this device");
          box.appendChild(one); return;
        }
        list.forEach(function(v){
          var r=document.createElement("div"); r.className="menu-row mrow";
          var nm=document.createElement("span"); nm.textContent=v.name+" · "+v.lang;
          var pv=document.createElement("button"); pv.className="pbtn act"; pv.type="button"; pv.textContent="▶";
          pv.setAttribute("aria-label", T("تجربة","Preview"));
          pv.addEventListener("click", function(e){
            e.stopPropagation();
            try{ synth.cancel(); }catch(_){}
            var u=new SpeechSynthesisUtterance(RTL()?"أهلاً، أنا نوفا. الصوت ده مناسب؟":"Hi, I am NOVA. Is this voice good?");
            u.voice=v; u.lang=v.lang; synth.speak(u);
          });
          r.appendChild(nm); r.appendChild(pv);
          r.addEventListener("click", function(){
            try{ localStorage.setItem("nova_voice", v.voiceURI||v.name); }catch(_){}
            [...box.children].forEach(function(c){ c.classList.remove("on"); });
            r.classList.add("on");
            if(window.NOVA_APP && NOVA_APP.toast) NOVA_APP.toast(T("الصوت اتغيّر","Voice changed"));
          });
          var cur=chosenVoice();
          if(cur && (cur.voiceURI===v.voiceURI||cur.name===v.name)) r.classList.add("on");
          box.appendChild(r);
        });
      }
      vsheet.querySelector("[data-x]").addEventListener("click", function(){ vsheet.style.display="none"; });
      vsheet.addEventListener("click", function(e){ if(e.target===vsheet) vsheet.style.display="none"; });
      window.__novaOpenVoices = function(){ paintVoices(); vsheet.style.display="flex"; };
      if(synth){ synth.onvoiceschanged = function(){ if(vsheet.style.display==="flex") paintVoices(); }; }
    }
  });
})();

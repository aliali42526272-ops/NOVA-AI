(function(){
  function go(){
    var ws=document.querySelector(".ws"), prev=document.getElementById("pPrev");
    if(!ws||!prev) return;
    var head=prev.querySelector(".ph");
    if(head && !document.getElementById("pvClose")){
      var x=document.createElement("button");
      x.id="pvClose"; x.className="pbtn"; x.type="button"; x.textContent="×";
      x.setAttribute("aria-label", document.documentElement.dir==="rtl" ? "إغلاق المعاينة" : "Close the preview");
      head.insertBefore(x, head.firstChild);
      x.addEventListener("click", function(){ ws.classList.remove("pvopen"); document.body.classList.remove("pvopen"); });
    }
    var pill=document.createElement("button");
    pill.id="pvPill"; pill.type="button";
    pill.textContent=document.documentElement.dir==="rtl" ? "المعاينة" : "Preview";
    document.body.appendChild(pill);
    pill.addEventListener("click", function(){
      try{ var seg=document.querySelector("#pPrev .ph button"); if(seg) seg.click(); }catch(_){}
      ws.classList.add("pvopen"); document.body.classList.add("pvopen");
    });
    var fr=document.getElementById("pvFrame");
    function hasSrc(){ return !!(fr && (fr.getAttribute("src")||fr.getAttribute("srcdoc"))); }
    if(fr){ new MutationObserver(function(){ if(hasSrc()) ws.classList.add("pvopen"); })
      .observe(fr,{attributes:true,attributeFilter:["src","srcdoc"]}); }
    new MutationObserver(function(){ document.body.classList.toggle("pvopen", ws.classList.contains("pvopen")); })
      .observe(ws,{attributes:true,attributeFilter:["class"]});
    setInterval(function(){
      var tree=document.querySelectorAll("#tree > *").length;
      pill.style.display = (document.body.classList.contains("inws") && (hasSrc()||tree>0)) ? "flex" : "none";
      pill.textContent = document.documentElement.dir==="rtl" ? "المعاينة" : "Preview";
    }, 900);
  }
  if(document.readyState!=="loading") go(); else document.addEventListener("DOMContentLoaded",go);
  setTimeout(go,600);
})();

// build trigger 2026-12-28

// deploy proof 2026-12-28b

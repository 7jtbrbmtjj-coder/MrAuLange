(() => {
    const modal=document.getElementById('tplModal'), groups=document.getElementById('tplGroups');
    function formattedTestSpecs(){
      const td=state.testData, specs=[];
      const tensionDimensions=TEST_SPECIMEN_DIMENSIONS.tension;
      const calibrationSide=kerfCalibrationSideIn(),calibrationLabel=kerfCalibrationDimensionLabel();
      specs.push({group:'Kerf Calibration',id:'kerfSquare',title:`${calibrationLabel} calibration square`,sub:'Measure the square plug that falls out',kind:'kerf',qty:1,calibrationLabel});
      td.tension.widths.forEach(w=>specs.push({group:'Tension',id:`t${String(w).replace('.','p')}`,title:`${formatDistanceWithUnit(Number(w))} coupon`,sub:Number(w)>=tensionDimensions.endWidthIn?'Plain strip tension test':'Dogbone tension coupon',kind:'tension',a:Number(w),qty:3,hasData:(td.tension.trials[String(w)]||[]).length>0}));
      td.compression.lengths.forEach(L=>td.compression.widths.forEach(w=>specs.push({group:'Compression',id:`c${String(L).replace('.','p')}x${String(w).replace('.','p')}`,title:`${formatDistanceWithUnit(Number(L))} × ${formatDistanceWithUnit(Number(w))}`,sub:'Compression column',kind:'compression',a:Number(L),b:Number(w),qty:3,hasData:(td.compression.trials[`${L}|${w}`]||[]).length>0})));
      td.hole.offsets.forEach(o=>{const distance=holeToEdgeDistanceFromCenterOffset(Number(o));if(distance<=0)return;specs.push({group:'Hole Tear-Out',id:`h${String(distance).replace('.','p')}`,title:`${formatDistanceWithUnit(distance)} hole-to-edge distance`,sub:`${formatDistanceWithUnit(memberHoleDiameterIn())} hole diameter`,kind:'hole',a:Number(o),qty:3,hasData:(td.hole.trials[String(o)]||[]).length>0})});
      return specs;
    }
    let specs=[];
    const preview=s=>s.kind==='kerf'?`<svg viewBox="0 0 200 120"><rect x="65" y="15" width="70" height="70" fill="none" stroke="black" stroke-width="2"/><text x="100" y="108" text-anchor="middle" font-size="10">${s.calibrationLabel}</text></svg>`:s.kind==='tension'?generateTensionTestSvg(s.a):s.kind==='compression'?generateCompressionTestSvg(s.a,s.b):generateHoleTearoutSvg(s.a);
    function updateKerfCalibrationHelp(){
      const unit=distanceUnit==='imperial'?'inches':'millimeters',dimension=kerfCalibrationDimensionLabel();
      document.getElementById('tplKerfCalibrationHelp').textContent=`Measure the ${dimension} square plug that falls out, not the opening left in the sheet. Enter its X and Y dimensions in ${unit}. The calculator uses the offset from its generated layout; cut a new square before recalibrating.`;
    }
    function renderSpecCards(){
      specs=formattedTestSpecs(); groups.innerHTML='';
      [...new Set(specs.map(s=>s.group))].forEach(name=>{
      const section=document.createElement('section');section.className='tpl-group';section.dataset.group=name;section.innerHTML=`<h3>${name}</h3><div class="tpl-card-grid"></div>`;
      const grid=section.querySelector('.tpl-card-grid');
      specs.filter(s=>s.group===name).forEach(s=>{
        const card=document.createElement('label');card.className='tpl-card';card.dataset.id=s.id;
        const status=s.hasData===undefined?'':`<br><span style="color:${s.hasData?'#22c55e':'#f59e0b'}">${s.hasData?'Recorded results':'No results entered yet'}</span>`;
        card.innerHTML=`<div class="tpl-card-top"><input class="tpl-select" type="checkbox"><div><div class="tpl-card-title">${s.title}</div><div class="tpl-card-sub">${s.sub}${status}</div></div></div><div class="tpl-preview">${preview(s)}</div><div class="tpl-qty-row"><span>Quantity</span><input class="tpl-qty" type="number" min="1" max="200" step="1" value="${s.qty}"></div>`;
        grid.appendChild(card);
      });groups.appendChild(section);
      });
    }
    const selected=()=>specs.flatMap(s=>{const card=groups.querySelector(`[data-id="${s.id}"]`),on=card.querySelector('.tpl-select').checked,q=Math.min(200,Math.max(1,parseInt(card.querySelector('.tpl-qty').value)||1));card.querySelector('.tpl-qty').value=q;return on?[{...s,q}]:[]});
    function update(){const list=selected(),box=document.getElementById('tplQueue');box.innerHTML=list.length?list.map(s=>`<div class="tpl-queue-item"><span>${s.title}</span><strong>${s.q}</strong></div>`).join(''):'<div class="tpl-empty">No specimens selected.</div>';document.getElementById('tplTotal').textContent=list.reduce((n,s)=>n+s.q,0)}
    groups.addEventListener('input',update);
    document.getElementById('testPieceLayoutBtn').addEventListener('click',()=>{updateDistanceUnitLabels();renderSpecCards();updateKerfCalibrationHelp();modal.classList.add('open');update()});
    const close=()=>modal.classList.remove('open');document.getElementById('tplClose').addEventListener('click',close);modal.addEventListener('click',e=>{if(e.target===modal)close()});
    window.addEventListener('keydown',e=>{if(e.key==='Escape'&&modal.classList.contains('open'))close()});
    document.getElementById('tplClear').addEventListener('click',()=>{groups.querySelectorAll('.tpl-select').forEach(x=>x.checked=false);update()});
    function buildSheetSvg(){const list=selected();if(!list.length){alert('Select at least one specimen.');return null}const rows=[];list.forEach(s=>{for(let i=0;i<s.q;i++)rows.push(s)});const cellW=420,cellH=150,cols=2,margin=20,w=margin*2+cellW*cols,h=margin*2+cellH*Math.ceil(rows.length/cols);const body=rows.map((s,i)=>{const x=margin+(i%cols)*cellW,y=margin+Math.floor(i/cols)*cellH;return `<g transform="translate(${x} ${y})"><rect width="400" height="130" rx="8" fill="white" stroke="#94a3b8"/><g transform="translate(0 5)">${preview(s).replace('<svg viewBox="0 0 400 120">','<svg width="400" height="120" viewBox="0 0 400 120">')}</g><text x="388" y="122" text-anchor="end" font-family="Arial" font-size="11" fill="#475569">${s.title}</text></g>`}).join('');return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="white"/>${body}</svg>`}
    function downloadSvg(){const svg=buildSheetSvg();if(!svg)return;const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'})),a=document.createElement('a');a.href=url;a.download='test-material-specimens.svg';a.click();URL.revokeObjectURL(url)}
    document.getElementById('tplExportSvg').addEventListener('click',downloadSvg);
    document.getElementById('tplOpenLayout').addEventListener('click',()=>{
      const list=selected(); if(!list.length){alert('Select at least one specimen.');return}
      const calibrationSide=kerfCalibrationSideIn();
      if(list.some(s=>s.kind==='kerf')){
        window.__kerfCalibrationCutOffset=state.settings.kerfOffset;
        window.__kerfCalibrationSideIn=calibrationSide;
      }
      const parts=[];
      const shortNum=v=>{
        const value=distanceUnit==='metric'?formatDistance(v):String(Number(v));
        return value.replace(/^0\./,'').replace('.','');
      };
      const shortCode=s=>s.kind==='kerf'?(distanceUnit==='imperial'?'K05':'K10'):s.kind==='compression'?`c${shortNum(s.a)}${shortNum(s.b)}`:s.kind==='tension'?`t${shortNum(s.a)}`:`h${shortNum(s.a)}`;
      list.forEach(s=>{const label=shortCode(s);for(let i=0;i<s.q;i++){
        if(s.kind==='kerf'){
          const side=calibrationSide;
          parts.push({kind:'test',testType:'kerf',label,length:side,width:side,endExtension:0,bodyWidth:side,profile:[[0,side/2],[side,side/2]],holeOffset:null});
        } else if(s.kind==='compression'){
          // Plain rectangular column, exactly as shown in the compression preview.
          const dimensions=TEST_SPECIMEN_DIMENSIONS.compression;
          const length=Number(s.a)||dimensions.defaultLengthsIn[0];
          const width=Number(s.b)||dimensions.defaultWidthsIn[1];
          parts.push({kind:'test',testType:'compression',label,length,width,endExtension:width/2,bodyWidth:width,profile:null,holeOffset:null});
        } else if(s.kind==='tension'){
          const dimensions=TEST_SPECIMEN_DIMENSIONS.tension;
          const w=Number(s.a)||dimensions.endWidthIn;
          const profile=w<dimensions.endWidthIn?buildTensionSpecimenProfile(w):null;
          parts.push({kind:'test',testType:'tension',label,length:dimensions.lengthIn,width:profile?dimensions.endWidthIn:w,endExtension:profile?0:w/2,bodyWidth:w,profile,holeOffset:null});
        } else {
          const dimensions=TEST_SPECIMEN_DIMENSIONS.hole;
          const off=Math.max(dimensions.defaultCenterOffsetIn,Number(s.a)||dimensions.defaultCenterOffsetIn);
          const hb=dimensions.bodyWidthIn/2, meet=Math.sqrt(Math.max(0,off*off-hb*hb)), phi=Math.atan2(hb,meet);
          const pts=[[-off,0]];
          for(let i=1;i<=dimensions.profileSegments;i++){const a=Math.PI-(Math.PI-phi)*i/dimensions.profileSegments;pts.push([off*Math.cos(a),off*Math.sin(a)]);}
          pts.push([dimensions.lengthIn-off,hb]);
          parts.push({kind:'test',testType:'hole',label,length:dimensions.lengthIn,width:2*off,endExtension:off,bodyWidth:dimensions.bodyWidthIn,profile:pts,holeOffset:off});
        }
      }});
      window.__testLayoutParts=parts; window.__openingTestLayout=true;
      // Keep the generator open underneath the layout tool so closing the
      // layout returns to the current specimen selections.
      document.getElementById('openCutLayoutBtn').click();
    });
    document.getElementById('tplApplyKerfCalibration').addEventListener('click',()=>{
      const measuredX=fromDisplayDistance(document.getElementById('tplMeasuredKerfX').value);
      const measuredY=fromDisplayDistance(document.getElementById('tplMeasuredKerfY').value);
      const status=document.getElementById('tplKerfCalibrationStatus');
      if(!Number.isFinite(measuredX)||measuredX<=0||!Number.isFinite(measuredY)||measuredY<=0){
        status.textContent='Enter positive measured dimensions for both sides.';
        return;
      }
      if(!Number.isFinite(window.__kerfCalibrationCutOffset)||!Number.isFinite(window.__kerfCalibrationSideIn)){
        status.textContent='Select the calibration square and generate its cut layout before applying measurements.';
        return;
      }
      const measuredAverage=(measuredX+measuredY)/2;
      const proposed=window.__kerfCalibrationCutOffset+(window.__kerfCalibrationSideIn-measuredAverage)/2;
      const limits=DISTANCE_SETTING_SPECS.kerfOffset;
      const rounded=fromDisplayDistance(Number(toDisplayDistance(proposed,"metric").toFixed(2)),"metric");
      const applied=Math.min(limits.max,Math.max(limits.min,rounded));
      const input=document.getElementById('kerfOffsetInput');
      setKerfOffsetInput(input,applied,limits);
      input.dispatchEvent(new Event('change',{bubbles:true}));
      const clamped=applied!==rounded||proposed<limits.min||proposed>limits.max;
      status.textContent=`Measured average: ${formatKerfOffsetWithUnit(measuredAverage)}. ${clamped?'Calculated value was outside the supported range; ':''}Per-side kerf offset ${clamped?'clamped and ':''}set to ${formatKerfOffsetWithUnit(applied)}.`;
    });
    document.getElementById('tplPreview').addEventListener('click',()=>{const svg=buildSheetSvg();if(!svg)return;const win=window.open('','_blank');if(!win){alert('Allow pop-ups to print the specimen sheet.');return}win.document.write(`<title>Test Material Specimens</title><style>body{margin:0}svg{width:100%;height:auto}@media print{@page{margin:.25in}}</style>${svg}<script>onload=()=>print()<\/script>`);win.document.close()});
    renderSpecCards(); update();
  })();

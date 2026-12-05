'use strict';
const {checkMemberShowParity}=require('./member-show-parity-browser-helper.cjs');
const assert=require('node:assert/strict'),pw=require('playwright');
(async()=>{
  const engine=process.env.BROWSER_ENGINE, browser=await pw[engine].launch({headless:true});
  const url='https://gogojoe312-max.github.io/utacheck/';
  const fs=require('node:fs');
  const expected=fs.readFileSync('index.html','utf8').match(/app\.js\?v=([\d.]+)/)[1];
  let deployed;
  for(let attempt=0;attempt<30 && deployed!==expected;attempt++){
    const response=await fetch(url+'?member-browser-check='+Date.now());
    if(response.ok)deployed=(await response.text()).match(/app\.js\?v=([\d.]+)/)?.[1];
    if(deployed!==expected)await new Promise(resolve=>setTimeout(resolve,4000));
  }
  assert.equal(deployed,expected);console.log('Public app',deployed);
  try{

    // Emit only synthetic fixture selections to make a failed browser run actionable.
    const observe={newContext:async(options)=>{
      const context=await browser.newContext(options);
      const close=context.close.bind(context); context.close=async()=>{
        for(const page of context.pages()){
          const state=await page.evaluate(()=>({
            version:typeof APP_VER==='string'?APP_VER:'',
            view:typeof U==='object'?U.view:'',
            shows:typeof S==='object'?S.shows.map(sw=>sw.id).filter(i=>['prior','normal','absence','another','latest','encore'].includes(i)):[],
            summaryOptions:Array.from(document.querySelectorAll('#summary-show option'),o=>o.value),
            selectedMember:document.querySelector('#summary-member option:checked')?.textContent.trim()||'',
            settings:document.querySelectorAll('.performance-folder [data-act="useshow"]').length,
            picker:document.querySelectorAll('.sheet [data-act="jumpshow"]').length,
            noteCount:document.querySelectorAll('.member-note').length,
            lyricLines:document.querySelectorAll('[data-lyric-line]').length,
          })).catch(()=>null);
          console.log('Browser profile',JSON.stringify(state));
          if(state?.version)assert.equal(state.version,expected);
        }
        return close();
      };
      return context;
    }};
    const owner={url:()=>url};
    console.log(JSON.stringify({site:url,engine,...await checkMemberShowParity(owner,390,{browser:observe})}));
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

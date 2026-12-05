'use strict';
const {checkMemberShowParity}=require('./member-show-parity-browser-helper.cjs');
const assert=require('node:assert/strict'),pw=require('playwright');
(async()=>{
  const engine=process.env.BROWSER_ENGINE, browser=await pw[engine].launch({headless:true});
  const url=process.env.QA_BASE_URL||'http://127.0.0.1:4149/';
  try{
    const owner={url:()=>url};
    console.log(JSON.stringify({site:url,engine,...await checkMemberShowParity(owner,390,{browser})}));
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

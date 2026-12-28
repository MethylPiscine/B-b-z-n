"use strict";
const os=require("node:os");

function select(raw,available){
  const value=(raw??"").trim().toLowerCase();
  const fixed=value==="3"||value==="4";
  const limit=fixed?Number(value):(available>=4?4:3);
  return Object.freeze({available,limit,automatic:!fixed,invalid:!fixed&&value!==""&&value!=="auto"});
}

// Resolve after process affinity is set. Never change a live pool's lane layout.
let active;
function policy(){
  return active??=select(process.env.BOBOZAN_AI_WORKERS,os.availableParallelism());
}
module.exports={policy,select};

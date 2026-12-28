/* 模型目录只提供已注册算法的配置和数据，不能指定要执行的代码。 */
(function(root,factory){
  if(typeof module==="object"&&module.exports) module.exports=factory();
  else (root.BoBoZanAI ||= {}).models=factory();
})(globalThis,function(){
  "use strict";
  const algorithms={
    hard:{label:"Hard",type:"builtin"},
    joint:{label:"Joint",type:"builtin"},
    d3:{label:"D3",type:"shared",requires:"dp-lp"},
    d5:{label:"D5",type:"shared",requires:"dp-lp"},
    d8:{label:"D8",type:"shared",requires:"dp-lp"},
    "dp-lp":{label:"DP-LP",type:"values"},
    "dp-table":{label:"DP-LP Table",type:"table"},
    cfr:{label:"CFR",type:"table"},
    ppo96:{label:"PPO",type:"weights"}
  };
  const modes=["standard","melee"];
  const validName=n=>typeof n==="string"&&/^[\p{L}\p{N}][\p{L}\p{N} ._()（）-]*$/u.test(n)&&!/[. ]$/.test(n);
  const validDefault=n=>typeof n==="string"&&n.startsWith("_")&&validName(n.slice(1));
  function parse(folder){
    if(typeof folder!=="string")return null;
    const m=/^(?:(0[0-9]) )?([A-Za-z0-9 -]+?)(?: \[([2-8])(?:-([2-8]))?\])?$/.exec(folder);
    if(!m||Number(m[3])>Number(m[4]))return null;
    const id=Object.keys(algorithms).find(k=>algorithms[k].label===m[2]);
    if(!id)return null;
    return {id,folder,priority:m[1]===undefined?null:Number(m[1]),
      players:m[3]?[Number(m[3]),Number(m[4]||m[3])]:null};
  }
  function folderFor(catalog,mode,id){
    if(catalog?.version!==1||!modes.includes(mode))throw Error("模型清单格式错误");
    const folders=Object.keys(catalog[mode]||{}).filter(f=>parse(f)?.id===id);
    if(folders.length!==1)throw Error(mode+" "+id+" 需要唯一算法目录");
    return folders[0];
  }
  function defaultPath(catalog,mode,id){
    const folder=folderFor(catalog,mode,id),names=catalog[mode][folder];
    if(!Array.isArray(names)||!names.every(n=>typeof n==="string"))throw Error("模型清单格式错误");
    const defaults=names.filter(n=>n.startsWith("_"));
    if(defaults.length!==1||!validDefault(defaults[0]))throw Error(id+" 需要唯一且有效的默认成果目录");
    return [mode,folder,defaults[0]];
  }
  function valuePath(catalog,mode){
    const folder=folderFor(catalog,mode,"dp-lp");
    // 旧版价值表直接放在算法目录，与 JSON 成果并存。
    if(!catalog.registry||catalog.registry[mode]?.["dp-lp"]?.flat)return [mode,folder];
    return defaultPath(catalog,mode,"dp-lp");
  }
  return {algorithms,modes,parse,validName,validDefault,folderFor,defaultPath,valuePath};
});

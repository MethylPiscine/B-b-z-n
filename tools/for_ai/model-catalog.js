"use strict";
const fs=require("node:fs"),path=require("node:path");
const {build,root}=require("../../js/server/model-catalog");
if(require.main===module){
  const file=path.join(root,"catalog.json");
  const catalog=build();
  for(const warning of catalog.warnings)console.warn(warning);
  const contents=JSON.stringify(catalog,null,2)+"\n";
  if(process.argv.includes("--check")){
    if(fs.readFileSync(file,"utf8").replace(/\r\n/g,"\n")!==contents)
      throw Error("静态清单与目录不一致，请运行 npm run models:build");
  }else fs.writeFileSync(file,contents);
  console.log("模型目录已核对",file);
}
module.exports={build};

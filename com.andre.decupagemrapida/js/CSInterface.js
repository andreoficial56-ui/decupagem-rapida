// CSInterface minimo (evalScript) - sem dependencia externa
function CSInterface(){}
CSInterface.prototype.evalScript=function(script,cb){
  if(window.__adobe_cep__){window.__adobe_cep__.evalScript(script,function(r){if(cb)cb(r);});}
  else if(cb){cb('EvalScript error.');}
};
CSInterface.prototype.getExtensionPath=function(){try{return window.__adobe_cep__.getSystemPath('extension');}catch(e){return '';}};

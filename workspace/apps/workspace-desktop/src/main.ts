import {app,BrowserWindow,dialog,session,shell} from "electron";
import path from "node:path";
import {PILOT_BASE_URL,PILOT_CERT_SHA256} from "./pilot-config";

const pilotBaseUrl=PILOT_BASE_URL;
const pilotOrigin=new URL(pilotBaseUrl).origin;
const expectedFingerprint=PILOT_CERT_SHA256.toLowerCase();

function createWindow(){
  const win=new BrowserWindow({
    width:1440,height:900,minWidth:1100,minHeight:700,show:false,
    title:"QLDA Workspace Pilot — Môi trường thử nghiệm",
    webPreferences:{preload:path.join(__dirname,"preload.js"),nodeIntegration:false,contextIsolation:true,sandbox:true,spellcheck:true}
  });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(({url})=>{
    if(new URL(url).origin===pilotOrigin)return{action:"allow"};
    void shell.openExternal(url);return{action:"deny"};
  });
  win.webContents.on("will-navigate",(event,url)=>{if(new URL(url).origin!==pilotOrigin)event.preventDefault()});
  win.once("ready-to-show",()=>win.show());
  void win.loadURL(`${pilotBaseUrl}/workspace/`);
}

app.whenReady().then(()=>{
  session.defaultSession.setCertificateVerifyProc((request,callback)=>{
    if(request.hostname!==new URL(pilotBaseUrl).hostname)return callback(-3);
    const actual=String(request.certificate.fingerprint||"").replace(/:/g,"").toLowerCase();
    if(expectedFingerprint&&actual===expectedFingerprint)return callback(0);
    callback(-2);
  });
  session.defaultSession.webRequest.onHeadersReceived((details,callback)=>callback({responseHeaders:{...details.responseHeaders,"X-QLDA-Environment":["pilot"]}}));
  createWindow();
  app.on("activate",()=>{if(BrowserWindow.getAllWindows().length===0)createWindow()});
}).catch(error=>dialog.showErrorBox("Không thể mở Workspace Pilot",String(error)));
app.on("window-all-closed",()=>{if(process.platform!=="darwin")app.quit()});

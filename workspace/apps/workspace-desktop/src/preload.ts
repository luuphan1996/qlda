import {contextBridge} from "electron";
contextBridge.exposeInMainWorld("qldaPilot",Object.freeze({environment:"pilot",desktop:true}));

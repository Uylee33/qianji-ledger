import {validateBook,emptyBook} from './book.js?v=13';
export class CloudLedger {
  constructor({userId,storage,tabId,request,onChange=()=>{},onBook=()=>{}}){
    this.userId=userId;
    this.storage=storage;
    this.key='qianji-cloud-v1:'+userId+':'+tabId;
    this.request=request;
    this.onChange=onChange;
    this.onBook=onBook;
    this.revision=0;
    this.book=emptyBook();
    this.generation=0;
    this.dirty=false;
    this.ready=false;
    this.inflight=null;
    this.conflict=null;
    this.state='loading';
    this.message='正在载入云账本';
    this.retryTimer=null;
    this.updatedAt=null;
  }
  status(state,message){this.state=state;this.message=message;this.onChange(this);}
  remember(){
    this.storage.setItem(this.key,JSON.stringify({revision:this.revision,book:this.book,dirty:this.dirty,updatedAt:this.updatedAt}));
  }
  async initialize(){
    let cached=null;
    try{
      const raw=this.storage.getItem(this.key);
      if(raw){cached=JSON.parse(raw);cached.book=validateBook(cached.book);}
    }catch{}
    try{
      const remote=await this.request('GET');
      this.revision=remote.revision;
      this.updatedAt=remote.updatedAt;
      this.ready=true;
      if(cached?.dirty){
        this.book=cached.book;
        this.dirty=true;
        this.onBook(this.book);
        if(cached.revision!==remote.revision){this.conflict=remote;this.status('conflict','其他设备已更新，请核对后继续同步');return;}
        this.remember();
        await this.flush();
        return;
      }
      this.book=validateBook(remote.book);
      try{this.remember();}catch{}
      this.onBook(this.book);
      this.status('synced','已同步到云端');
    }catch(error){
      if(error.status===401){this.status('auth','登录已过期，请重新登录');return;}
      if(cached){
        this.book=cached.book;
        this.revision=cached.revision;
        this.updatedAt=cached.updatedAt;
        this.dirty=!!cached.dirty;
        this.ready=true;
        this.onBook(this.book);
      }
      this.status('offline',cached?'云端连接中断，本机修改会等待同步':'云账本暂未载入，请重试');
    }
  }
  save(book){
    if(!this.ready)return false;
    const previous=this.book,previousDirty=this.dirty;
    try{
      this.book=validateBook(book);
      this.dirty=true;
      this.remember();
      this.generation++;
    }catch(error){
      this.book=previous;
      this.dirty=previousDirty;
      this.status('error','本机暂存失败，请导出账本并检查浏览器存储');
      return false;
    }
    if(this.conflict){this.status('conflict','有待核对的版本，本机修改已暂存');return true;}
    this.status('pending','已暂存，正在同步');
    void this.flush();
    return true;
  }
  flush(){
    if(this.inflight)return this.inflight;
    if(!this.ready||!this.dirty||this.conflict)return Promise.resolve();
    clearTimeout(this.retryTimer);
    this.inflight=this.upload().finally(()=>{this.inflight=null;});
    return this.inflight;
  }
  async upload(){
    while(this.dirty&&!this.conflict){
      const generation=this.generation;
      const book=structuredClone(this.book);
      this.status('saving','正在同步到云端');
      try{
        const saved=await this.request('PUT',{revision:this.revision,book});
        this.revision=saved.revision;
        this.updatedAt=saved.updatedAt;
        this.dirty=this.generation!==generation;
        try{this.remember();}catch{}
        if(!this.dirty)this.status('synced','已同步到云端');
      }catch(error){
        if(error.status===409){
          this.conflict=error.payload;
          this.status('conflict','其他设备已更新，请核对后继续同步');
        }else if(error.status===401){
          this.status('auth','登录已过期，本机修改已暂存');
        }else{
          this.status('offline',error.message||'暂未同步，本机修改已暂存');
          this.retryTimer=setTimeout(()=>void this.flush(),30000);
          this.retryTimer.unref?.();
        }
        return;
      }
    }
  }
  async refresh(){
    if(!this.ready){await this.initialize();return;}
    if(this.dirty){await this.flush();return;}
    if(this.inflight||this.conflict)return;
    try{
      const remote=await this.request('GET');
      // An edit may have happened while this read was in flight.
      if(this.dirty||this.inflight||this.conflict)return;
      if(remote.revision!==this.revision){
        this.book=validateBook(remote.book);
        this.revision=remote.revision;
        this.updatedAt=remote.updatedAt;
        try{this.remember();}catch{}
        this.onBook(this.book);
      }
      this.status('synced','已同步到云端');
    }catch(error){this.status(error.status===401?'auth':'offline',error.status===401?'登录已过期，请重新登录':'暂时无法连接云端');}
  }
  async resolve(choice){
    if(!this.conflict)return;
    const remote=this.conflict;
    if(choice==='remote'){
      const local=JSON.stringify({format:'qianji-cloud-backup',version:1,book:this.book});
      this.storage.setItem(this.key+':before-conflict:'+Date.now(),local);
      this.book=validateBook(remote.book);
      this.revision=remote.revision;
      this.updatedAt=remote.updatedAt;
      this.dirty=false;
      this.conflict=null;
      this.remember();
      this.onBook(this.book);
      this.status('synced','已采用云端版本，本机版本已留存');
    }else if(choice==='local'){
      this.revision=remote.revision;
      this.conflict=null;
      this.dirty=true;
      this.remember();
      await this.flush();
    }
  }
  stop(){clearTimeout(this.retryTimer);}
}

import {useId,useLayoutEffect,useRef,type ReactNode} from 'react'

export function Modal({className,label,close,children}:{
  className:string,label:string,close:()=>void,children:ReactNode
}){
  const ref=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    const dialog=ref.current!
    dialog.showModal()
    return ()=>dialog.close()
  },[])
  return <dialog ref={ref} aria-labelledby={label} className={className}
    onKeyDown={e=>{if(e.key==='Escape')e.stopPropagation()}}
    onCancel={e=>{e.preventDefault();close()}}>{children}</dialog>
}

export function ConfirmModal({heading,action,danger=false,close,confirm,children}:{
  heading:string,action:string,danger?:boolean,close:()=>void,confirm:()=>void,children:ReactNode
}){
  const label=useId()
  return <Modal className="sharing confirmation" label={label} close={close}>
    <button className="share-close" aria-label="Close confirmation" onClick={close}>×</button>
    <h2 id={label}>{heading}</h2>
    <p>{children}</p>
    <div className="confirmation-actions">
      <button className="quiet" onClick={close}>Cancel</button>
      <button className={danger?'delete-confirm':''} onClick={confirm}>{action}</button>
    </div>
  </Modal>
}

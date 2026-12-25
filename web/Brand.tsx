import logo from './folio.svg'

export function Brand({compact=false}:{compact?:boolean}) {
  return <span className="folio-brand">
    <img src={logo} width="36" height="36" alt=""/>
    {!compact && <span>Folio</span>}
  </span>
}

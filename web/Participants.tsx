export interface Participant {name:string,color:string}

export function Participants({people}:{people:Participant[]}) {
  if (!people.length) return null
  return <ul className="participants" aria-label="Online participants">{people.map(person=>{
    const initials=Array.from(person.name)[0].toLocaleUpperCase()
    return <li key={person.name} title={person.name}><span className="avatar" aria-hidden="true" style={{backgroundColor:person.color}}>{initials}</span><span className="sr-label">{person.name}</span></li>
  })}</ul>
}

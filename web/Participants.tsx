export interface Participant {name:string,color:string}

export function Participants({people}:{people:Participant[]}) {
  if (!people.length) return null
  return <ul className="participants" aria-label="Online participants">{people.map(person=>{
    const initials=person.name.split(/\s+/u).slice(0,2).map(word=>Array.from(word)[0]).join('').toLocaleUpperCase()
    return <li key={person.name}><span className="avatar" aria-hidden="true" style={{backgroundColor:person.color}}>{initials}</span>{person.name}</li>
  })}</ul>
}

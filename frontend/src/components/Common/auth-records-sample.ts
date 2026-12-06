/* Made-up rows for the sign-in page's Records slide. No real resident: names are plain
   placeholders and the ID numbers are obviously fake. Replace the rows here to change
   what the slide shows; nothing else reads this file. */

export type SampleResident = {
  id: number
  first: string
  middle: string
  last: string
  idNumber: string
  house: string
  street: string
  purok: number
  birthdate: string
  sex: "Male" | "Female"
  civilStatus: "Single" | "Married" | "Widow/Widower" | "Legally Separated"
  occupation: string
}

export const SAMPLE_RESIDENTS: SampleResident[] = [
  {
    id: 1,
    first: "Juan",
    middle: "A.",
    last: "Dela Cruz",
    idNumber: "SAMPLE-0001",
    house: "12",
    street: "Rizal St",
    purok: 3,
    birthdate: "1984-03-12",
    sex: "Male",
    civilStatus: "Married",
    occupation: "Driver",
  },
  {
    id: 2,
    first: "Maria",
    middle: "B.",
    last: "Santos",
    idNumber: "SAMPLE-0002",
    house: "27",
    street: "Mabini St",
    purok: 1,
    birthdate: "1991-07-21",
    sex: "Female",
    civilStatus: "Single",
    occupation: "Teacher",
  },
  {
    id: 3,
    first: "Pedro",
    middle: "C.",
    last: "Reyes",
    idNumber: "SAMPLE-0003",
    house: "5",
    street: "Bonifacio St",
    purok: 5,
    birthdate: "1958-11-02",
    sex: "Male",
    civilStatus: "Widow/Widower",
    occupation: "Retired",
  },
  {
    id: 4,
    first: "Ana",
    middle: "D.",
    last: "Garcia",
    idNumber: "SAMPLE-0004",
    house: "88",
    street: "Luna St",
    purok: 2,
    birthdate: "1977-01-30",
    sex: "Female",
    civilStatus: "Married",
    occupation: "Vendor",
  },
  {
    id: 5,
    first: "Jose",
    middle: "E.",
    last: "Ramos",
    idNumber: "SAMPLE-0005",
    house: "41",
    street: "Del Pilar St",
    purok: 4,
    birthdate: "2002-09-15",
    sex: "Male",
    civilStatus: "Single",
    occupation: "Student",
  },
  {
    id: 6,
    first: "Rosa",
    middle: "F.",
    last: "Mendoza",
    idNumber: "SAMPLE-0006",
    house: "16",
    street: "Burgos St",
    purok: 6,
    birthdate: "1969-05-08",
    sex: "Female",
    civilStatus: "Married",
    occupation: "Housewife",
  },
  {
    id: 7,
    first: "Carlos",
    middle: "G.",
    last: "Flores",
    idNumber: "SAMPLE-0007",
    house: "63",
    street: "Rizal St",
    purok: 3,
    birthdate: "1980-12-19",
    sex: "Male",
    civilStatus: "Married",
    occupation: "Carpenter",
  },
  {
    id: 8,
    first: "Elena",
    middle: "H.",
    last: "Bautista",
    idNumber: "SAMPLE-0008",
    house: "9",
    street: "Mabini St",
    purok: 1,
    birthdate: "1996-04-27",
    sex: "Female",
    civilStatus: "Single",
    occupation: "Clerk",
  },
  {
    id: 9,
    first: "Ramon",
    middle: "I.",
    last: "Aquino",
    idNumber: "SAMPLE-0009",
    house: "34",
    street: "Luna St",
    purok: 2,
    birthdate: "1951-08-03",
    sex: "Male",
    civilStatus: "Widow/Widower",
    occupation: "Retired",
  },
  {
    id: 10,
    first: "Luz",
    middle: "J.",
    last: "Torres",
    idNumber: "SAMPLE-0010",
    house: "72",
    street: "Bonifacio St",
    purok: 5,
    birthdate: "1988-02-14",
    sex: "Female",
    civilStatus: "Married",
    occupation: "Nurse",
  },
  {
    id: 11,
    first: "Mario",
    middle: "K.",
    last: "Villanueva",
    idNumber: "SAMPLE-0011",
    house: "21",
    street: "Del Pilar St",
    purok: 4,
    birthdate: "1973-10-09",
    sex: "Male",
    civilStatus: "Legally Separated",
    occupation: "Farmer",
  },
  {
    id: 12,
    first: "Gloria",
    middle: "L.",
    last: "Castillo",
    idNumber: "SAMPLE-0012",
    house: "50",
    street: "Burgos St",
    purok: 6,
    birthdate: "1999-06-23",
    sex: "Female",
    civilStatus: "Single",
    occupation: "Cashier",
  },
  {
    id: 13,
    first: "Noel",
    middle: "M.",
    last: "Navarro",
    idNumber: "SAMPLE-0013",
    house: "7",
    street: "Rizal St",
    purok: 3,
    birthdate: "1965-03-30",
    sex: "Male",
    civilStatus: "Married",
    occupation: "Tricycle driver",
  },
  {
    id: 14,
    first: "Teresa",
    middle: "N.",
    last: "Domingo",
    idNumber: "SAMPLE-0014",
    house: "95",
    street: "Mabini St",
    purok: 1,
    birthdate: "1982-09-05",
    sex: "Female",
    civilStatus: "Married",
    occupation: "Barangay worker",
  },
  {
    id: 15,
    first: "Ben",
    middle: "O.",
    last: "Pascual",
    idNumber: "SAMPLE-0015",
    house: "18",
    street: "Luna St",
    purok: 2,
    birthdate: "2005-01-11",
    sex: "Male",
    civilStatus: "Single",
    occupation: "Student",
  },
  {
    id: 16,
    first: "Liza",
    middle: "P.",
    last: "Salazar",
    idNumber: "SAMPLE-0016",
    house: "66",
    street: "Bonifacio St",
    purok: 5,
    birthdate: "1975-12-01",
    sex: "Female",
    civilStatus: "Married",
    occupation: "Seamstress",
  },
]

export const fullName = (r: SampleResident) =>
  `${r.last}, ${r.first} ${r.middle}`

export function sampleAge(birthdate: string, today = new Date()) {
  const [y, m, d] = birthdate.split("-").map(Number)
  let age = today.getFullYear() - y
  if (
    today.getMonth() + 1 < m ||
    (today.getMonth() + 1 === m && today.getDate() < d)
  )
    age -= 1
  return age
}

export const sampleAddress = (r: SampleResident) =>
  `${r.house} ${r.street}, Purok ${r.purok}`

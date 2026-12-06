#!/usr/bin/env node
// Write a deterministic workspace: N reports of ~6000 chars, each with a few unique, checkable facts
// buried in filler, so a fold has something to lose and a recall has something to find.
//   node fixture.mjs <dir> [count]
import fs from 'node:fs'
import path from 'node:path'
const [dir, countArg] = process.argv.slice(2)
const count = Number(countArg ?? 6)
const cities = ['Arden', 'Brisk', 'Calder', 'Dunmore', 'Elsby', 'Farrow', 'Glenna', 'Hollin', 'Islay', 'Jarrow']
const words = 'the survey team recorded routine observations across several districts and noted that traffic patterns, rainfall, school enrolment and market prices followed their seasonal course without notable departures from the previous year'.split(' ')
function filler(seed, n) {
  let x = seed, out = []
  for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) % 2147483648; out.push(words[x % words.length]) }
  return out.join(' ')
}
fs.mkdirSync(path.join(dir, 'reports'), { recursive: true })
const facts = []
for (let k = 0; k < count; k++) {
  const city = cities[k]
  const code = `${city.slice(0, 3).toUpperCase()}-${(4100 + 37 * k)}`
  const budget = (1.2 + 0.35 * k).toFixed(2)
  const engineer = ['M. Okafor', 'L. Brandt', 'S. Ilves', 'R. Tanaka', 'D. Moreau', 'A. Haddad', 'P. Novak', 'K. Lind'][k % 8]
  const text = [
    `# Field report: ${city}`,
    '',
    filler(k * 7 + 1, 300) + '.',
    '',
    `Key finding: the ${city} water main replacement is tracked under permit ${code}, with an approved budget of ${budget} million and site engineer ${engineer}.`,
    '',
    filler(k * 7 + 2, 300) + '.',
    '',
    `Risk: the ${city} works must finish before week ${12 + k} because the river crossing closes after that.`,
    '',
    filler(k * 7 + 3, 200) + '.',
  ].join('\n')
  fs.writeFileSync(path.join(dir, 'reports', `${city.toLowerCase()}.md`), text)
  facts.push({ city, code, budget, engineer, week: 12 + k })
}
// The answer key goes next to the workspace, not inside it, so the agent cannot read it.
fs.writeFileSync(path.join(path.dirname(path.resolve(dir)), 'facts.json'), JSON.stringify(facts, null, 1))
console.log(`wrote ${count} reports to ${dir}/reports`)

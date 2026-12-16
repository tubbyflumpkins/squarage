// Checks for the Mateo colour-name match (lib/poseColors.ts): accent- and case-insensitive,
// exact otherwise. Usage: npx tsx scripts/verifyPoseColors.ts
import { POSE_FINISHES, sameColorName } from '../lib/poseColors'

let checks = 0
let failures = 0
function check(name: string, ok: boolean) {
  checks++
  if (!ok) {
    failures++
    console.log(`  FAIL ${name}`)
  }
}

for (const other of ['Rose', 'rose', 'ROSÉ', 'Rosé', 'Rosé', ' Rose ']) {
  check(`Rosé matches ${JSON.stringify(other)}`, sameColorName('Rosé', other))
  check(`${JSON.stringify(other)} matches Rosé (either order)`, sameColorName(other, 'Rosé'))
}
check('Rosé does not match Rosewood', !sameColorName('Rosé', 'Rosewood'))
check('Rosé does not match an empty string', !sameColorName('Rosé', ''))
check('an empty string does not match an empty string', !sameColorName('', ''))
check('Rosé does not match a blank string', !sameColorName('Rosé', '   '))
for (const a of POSE_FINISHES) {
  const hits = POSE_FINISHES.filter((b) => sameColorName(a.name, b.name)).map((b) => b.name)
  check(`${a.name} matches only itself in the list`, hits.length === 1 && hits[0] === a.name)
}

console.log(failures === 0 ? `OK: ${checks} checks passed` : `${failures} of ${checks} checks failed`)
process.exit(failures === 0 ? 0 : 1)

// Checks for the Mateo colour-name match (lib/poseColors.ts): accent- and case-insensitive,
// exact otherwise. Usage: npx tsx scripts/verifyPoseColors.ts
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as pose from '../lib/poseColors'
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

// With the switch unset the Mateo page is exactly what is live (origin/main): the variant is found by `===`, so
// Shopify's "Rose" is NOT the list's "Rosé" there, and the sticky bar is handed the variant as it is. Only admin
// mode matches without accents.
{
  const matches = (pose as unknown as { variantColorMatches?: (value: string, name: string, source: string) => boolean }).variantColorMatches
  check('Shopify mode: the match is exact, as live (Rose is not Rosé; the same spelling is)', typeof matches === 'function' && !matches('Rose', 'Rosé', 'shopify') && !matches('rosé', 'Rosé', 'shopify') && !matches(' Rosé', 'Rosé', 'shopify') && matches('Rosé', 'Rosé', 'shopify') && matches('Squarage', 'Squarage', 'shopify'))
  check('admin mode: the match ignores accents and case', typeof matches === 'function' && matches('Rose', 'Rosé', 'admin') && matches('ROSÉ', 'Rosé', 'admin') && !matches('Rosewood', 'Rosé', 'admin') && !matches('', '', 'admin'))
  const page = readFileSync(join(__dirname, '..', 'components/MateoProductPage.tsx'), 'utf8')
  check('the page finds the variant by that rule with the site\'s own mode', /colorNamesLower\.includes\(o\.name\.toLowerCase\(\)\) && variantColorMatches\(o\.value, colorName, catalogSource\(\)\)/.test(page) && !/sameColorName/.test(page))
  check('the sticky bar is handed the variant unchanged unless the site is in admin mode', /selectedVariant=\{catalogSource\(\) === 'admin' \? \{ \.\.\.selectedVariant, title: selectedColorName \?\? selectedVariant\.title \} : selectedVariant\}/.test(page))
}

console.log(failures === 0 ? `OK: ${checks} checks passed` : `${failures} of ${checks} checks failed`)
process.exit(failures === 0 ? 0 : 1)

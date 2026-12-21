/**
 * The site fonts ship inside the repo.
 *
 * next/font/google downloads the fonts during every build. Google sometimes
 * answers with extensionless `/l/font?kit=` URLs, which Next 16.1 cannot parse,
 * so the build fails at random (vercel/next.js#99114, a failed deploy on
 * 2026-12-18). The same files, ranges and fallback metrics Next generated are
 * now served from app/fonts, so the build never contacts Google.
 */

import { describe, it, expect } from '@jest/globals'
import { existsSync, readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'

const root = process.cwd()
const read = (path: string): string => readFileSync(join(root, path), 'utf8')
const css = existsSync(join(root, 'app/fonts/fonts.css')) ? read('app/fonts/fonts.css') : ''

interface Face { family: string; weight?: string; src: string; range?: string }

const faces: Face[] = [...css.matchAll(/@font-face\s*{([^}]*)}/g)].map(([, body]) => {
  const prop = (name: string): string | undefined =>
    body.match(new RegExp(`${name}\\s*:\\s*([^;]+)`))?.[1].trim()
  return {
    family: (prop('font-family') ?? '').replace(/["']/g, ''),
    weight: prop('font-weight'),
    src: prop('src') ?? '',
    range: prop('unicode-range'),
  }
})
const familyFaces = (family: string): Face[] => faces.filter((face) => face.family === family)

function sourceFiles(dir: string): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(join(root, path)).isDirectory()) return sourceFiles(path)
    return /\.(ts|tsx|js|jsx|css)$/.test(name) ? [path] : []
  })
}

const LATIN = 'U+0000-00FF'

describe('self-hosted fonts', () => {
  it('no code loads fonts from Google at build time', () => {
    const users = ['app', 'components', 'lib'].flatMap(sourceFiles)
      .filter((path) => /(from|import|require\()\s*['"]next\/font\/google['"]/.test(read(path)))
    expect(users).toEqual([])
  })

  it.each([
    ['Inter', ['100 900'], 7],
    ['Plus Jakarta Sans', ['500', '600', '700', '800'], 4],
    ['Playfair Display', ['400', '700'], 4],
  ])('%s keeps every weight and language range', (family, weights, ranges) => {
    const list = familyFaces(family)
    expect([...new Set(list.map((face) => face.weight))].sort()).toEqual([...weights].sort())
    for (const weight of weights) {
      const ofWeight = list.filter((face) => face.weight === weight)
      expect(ofWeight).toHaveLength(ranges)
      expect(ofWeight.some((face) => face.range?.startsWith(LATIN))).toBe(true)
    }
  })

  it('every font file it points to is in the repo', () => {
    const files = faces.flatMap((face) => [...face.src.matchAll(/url\(["']?\.\/([^"')]+)/g)].map((m) => m[1]))
    expect(files.length).toBe(31)
    for (const file of files) expect(existsSync(join(root, 'app/fonts', file))).toBe(true)
    expect(faces.every((face) => !/fonts\.(googleapis|gstatic)\.com/.test(face.src))).toBe(true)
  })

  it('keeps the size-matched fallbacks that stop text jumping while loading', () => {
    expect(familyFaces('Inter Fallback')[0]?.src).toMatch(/local\(["']?Arial/)
    expect(familyFaces('Plus Jakarta Sans Fallback')[0]?.src).toMatch(/local\(["']?Arial/)
    expect(familyFaces('Playfair Display Fallback')[0]?.src).toMatch(/local\(["']?Times New Roman/)
  })

  it('sets the same CSS variables the site already uses', () => {
    expect(css).toMatch(/--font-inter:\s*"Inter",\s*"Inter Fallback"/)
    expect(css).toMatch(/--font-jakarta:\s*"Plus Jakarta Sans",\s*"Plus Jakarta Sans Fallback"/)
    expect(css).toMatch(/--font-playfair:\s*"Playfair Display",\s*"Playfair Display Fallback"/)
  })

  it('the root layout uses them', () => {
    const layout = read('app/layout.tsx')
    expect(layout).toContain("import './fonts/fonts.css'")
    expect(layout).toMatch(/className=\{?[`"'][^`"']*app-font-vars/)
    expect(layout).toMatch(/app-font-inter/)
  })

  it('ships the font licence', () => {
    expect(existsSync(join(root, 'app/fonts/OFL.txt'))).toBe(true)
  })
})

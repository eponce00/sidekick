/**
 * @license
 * Portions adapted from lucide-react's Icon component (https://github.com/lucide-icons/lucide,
 * v0.563.0) under the ISC License:
 *
 * Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2026 as part of Feather (MIT).
 * All other copyright (c) for Lucide are held by Lucide Contributors 2026.
 *
 * Permission to use, copy, modify, and/or distribute this software for any purpose with or without
 * fee is hereby granted, provided that the above copyright notice and this permission notice
 * appear in all copies.
 *
 * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS
 * SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE
 * AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
 * WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT,
 * NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE
 * OF THIS SOFTWARE.
 */

// One component per icon, built from its drawing the way lucide-react builds its own: the SVG
// defaults, a class naming the icon, and hiding it from assistive technology unless it is named.
import { createElement, forwardRef } from 'react'
import type { ForwardRefExoticComponent, RefAttributes, SVGProps } from 'react'

/** An icon's drawing: SVG element names and their attributes, on a 24-unit grid. */
export type IconNode = ReadonlyArray<
  readonly [tag: string, attributes: Readonly<Record<string, string | number>>]
>

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'ref'> {
  size?: number | string
}

export type IconComponent = ForwardRefExoticComponent<IconProps & RefAttributes<SVGSVGElement>>

/** The soft fill under an outlined shape: the text color, faint enough to read as a tint. */
export const TINT = { fill: 'currentColor', fillOpacity: 0.2 } as const
/** The tint alone, for an area whose outline is drawn by other strokes. */
export const TINT_ONLY = { ...TINT, stroke: 'none' } as const
/** A solid mark with no outline, such as a dot. */
export const SOLID = { fill: 'currentColor', stroke: 'none' } as const
/** A solid shape that keeps its rounded outline. */
export const SOLID_OUTLINED = { fill: 'currentColor' } as const

const ACCESSIBLE_PROPS = ['aria-label', 'aria-labelledby', 'role'] as const

export function createIcon(name: string, node: IconNode): IconComponent {
  const className = `glyph glyph-${name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()}`
  const children = node.map(([tag, attributes], index) =>
    createElement(tag, { key: index, ...attributes })
  )
  const Icon = forwardRef<SVGSVGElement, IconProps>(function Icon(
    { size = 24, strokeWidth = 2, className: extraClassName, ...rest },
    ref
  ) {
    // An icon is decoration unless the caller names it.
    const named = ACCESSIBLE_PROPS.some((prop) => rest[prop] !== undefined)
    return createElement(
      'svg',
      {
        ref,
        xmlns: 'http://www.w3.org/2000/svg',
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        className: extraClassName ? `${className} ${extraClassName}` : className,
        ...(named ? {} : { 'aria-hidden': true }),
        ...rest
      },
      children
    )
  })
  Icon.displayName = name
  return Icon
}

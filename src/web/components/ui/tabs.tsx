import type { ReactNode } from 'react'
import { Tabs } from '@ark-ui/react/tabs'
import { css, cva, cx } from 'styled-system/css'

export const tabList = cva({
  base: { display: 'flex', flexShrink: 0 },
  variants: {
    variant: {
      line: { borderBottomWidth: '1px', borderColor: 'border.default' },
      subtle: { gap: '1' },
    },
    size: {
      md: {},
      sm: {},
    },
  },
  compoundVariants: [
    { variant: 'line', size: 'md', css: { gap: '4' } },
    { variant: 'line', size: 'sm', css: { gap: '1', borderColor: 'border.subtle' } },
  ],
  defaultVariants: { variant: 'line', size: 'md' },
})

export const tabTrigger = cva({
  base: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '1.5',
    fontWeight: 'medium',
    color: 'fg.muted',
    whiteSpace: 'nowrap',
    cursor: 'pointer',
    outline: 'none',
    transition: 'background 120ms, color 120ms, border-color 120ms',
    _hover: { color: 'fg.default' },
    _focusVisible: { outline: '2px solid', outlineColor: 'accent.default', outlineOffset: '1px' },
  },
  variants: {
    variant: {
      line: {
        mb: '-1px',
        borderBottomWidth: '2px',
        borderColor: 'transparent',
        _selected: { color: 'fg.default', borderColor: 'accent.default' },
      },
      subtle: {
        borderRadius: 'md',
        _hover: { bg: 'bg.muted' },
        _selected: { color: 'fg.default', bg: 'bg.muted' },
      },
    },
    size: {
      md: { fontSize: 'sm' },
      sm: { fontSize: 'xs' },
    },
  },
  compoundVariants: [
    { variant: 'line', size: 'md', css: { h: '9', px: '1' } },
    { variant: 'line', size: 'sm', css: { h: '7', px: '2' } },
    { variant: 'subtle', size: 'md', css: { h: '8', px: '3' } },
    { variant: 'subtle', size: 'sm', css: { h: '7', px: '2.5' } },
  ],
  defaultVariants: { variant: 'line', size: 'md' },
})

interface TabBarProps<T extends string> {
  value: T
  onChange: (value: T) => void
  tabs: { value: T, label: ReactNode }[]
  label: string
  variant?: 'line' | 'subtle'
  size?: 'md' | 'sm'
  className?: string
}

export function TabBar<T extends string>({ value, onChange, tabs, label, variant = 'line', size = 'md', className }: TabBarProps<T>) {
  return (
    <Tabs.Root value={value} onValueChange={details => onChange(details.value as T)}>
      <Tabs.List aria-label={label} className={cx(tabList({ variant, size }), css({ overflowX: 'auto', scrollbarWidth: 'none' }), className)}>
        {tabs.map(tab => (
          <Tabs.Trigger key={tab.value} value={tab.value} className={tabTrigger({ variant, size })}>
            {tab.label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
    </Tabs.Root>
  )
}

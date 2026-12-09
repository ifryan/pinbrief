'use client'
import { PinBrief } from '@pinbrief/react'
export function Review() {
  return (
    <PinBrief
      project="storefront"
      allowHosts={['localhost']}
      hubUrl={process.env.NEXT_PUBLIC_REVIEW_HUB ?? 'http://localhost:4317'}
    />
  )
}

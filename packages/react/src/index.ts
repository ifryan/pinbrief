'use client'
import { useEffect } from 'react'
import { mountPinBrief, type PinBriefConfig } from 'pinbrief'
export function PinBrief({ project, hubUrl, allowHosts, excludeSelector }: PinBriefConfig) {
  const hosts = JSON.stringify(allowHosts ?? [])
  useEffect(
    () => mountPinBrief({ project, hubUrl, allowHosts: JSON.parse(hosts), excludeSelector }),
    [project, hubUrl, hosts, excludeSelector],
  )
  return null
}

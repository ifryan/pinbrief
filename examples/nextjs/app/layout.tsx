import { Review } from '@site/review'
import type { ReactNode } from 'react'
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <Review />
      </body>
    </html>
  )
}

import { createFileRoute } from '@tanstack/react-router'
import { ComingSoon } from '../../components/Page.tsx'

export const Route = createFileRoute('/_app/reports')({ component: () => <ComingSoon section="reports" /> })

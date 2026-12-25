// The sections of the app, for the sidebar and the command menu.
import { BarChart3, Building2, CircleCheck, Inbox, Kanban, Settings, Sun, Users, Zap } from 'lucide-react'

export const primarySections = [
  { to: '/', key: 'today', icon: Sun },
  { to: '/inbox', key: 'inbox', icon: Inbox },
  { to: '/deals', key: 'deals', icon: Kanban },
  { to: '/contacts', key: 'contacts', icon: Users },
  { to: '/companies', key: 'companies', icon: Building2 },
  { to: '/tasks', key: 'tasks', icon: CircleCheck },
  { to: '/reports', key: 'reports', icon: BarChart3 },
] as const

export const secondarySections = [
  { to: '/automations', key: 'automations', icon: Zap },
  { to: '/settings', key: 'settings', icon: Settings },
] as const

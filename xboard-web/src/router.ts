import { createRouter, createWebHistory } from 'vue-router'
import HomePage from './pages/HomePage.vue'
import { api, getToken, setToken, trackVisit } from './admin/api'
import type { AdminUser } from './admin/types'

const router = createRouter({
  history: createWebHistory(),
  scrollBehavior(to) {
    if (to.hash) return { el: to.hash, behavior: 'smooth' }
    return { top: 0 }
  },
  routes: [
    { path: '/', name: 'home', component: HomePage },
    { path: '/community', name: 'community', component: () => import('./pages/CommunityPage.vue') },
    { path: '/contributors', name: 'contributors', component: () => import('./pages/ContributorsPage.vue') },
    { path: '/feedback', name: 'feedback', component: () => import('./pages/FeedbackPage.vue') },
    { path: '/pricing', name: 'pricing', component: () => import('./pages/PricingPage.vue') },
    { path: '/changelog', name: 'changelog', component: () => import('./pages/ChangelogPage.vue') },
    { path: '/releases', name: 'releases', component: () => import('./pages/ReleasesHistoryPage.vue') },
    { path: '/docs', name: 'docs', component: () => import('./pages/DocsPage.vue') },
    { path: '/admin/login', name: 'admin-login', component: () => import('./pages/admin/LoginPage.vue') },
    {
      path: '/admin',
      component: () => import('./layouts/AdminLayout.vue'),
      children: [
        { path: '', name: 'admin-home', alias: ['dashboard'], component: () => import('./pages/admin/DashboardPage.vue') },
        { path: 'users', name: 'admin-users', component: () => import('./pages/admin/UsersPage.vue') },
        { path: 'connections', name: 'admin-connections', component: () => import('./pages/admin/ConnectionsPage.vue') },
        { path: 'plans', name: 'admin-plans', component: () => import('./pages/admin/PlansPage.vue') },
        { path: 'orders', name: 'admin-orders', component: () => import('./pages/admin/OrdersPage.vue') },
        { path: 'feedback', name: 'admin-feedback', component: () => import('./pages/admin/FeedbackPage.vue') },
        { path: 'ads', name: 'admin-ads', component: () => import('./pages/admin/AdsPage.vue') },
        { path: 'community', name: 'admin-community', component: () => import('./pages/admin/CommunitySettings.vue') },
        { path: 'visits', name: 'admin-visits', component: () => import('./pages/admin/VisitsPage.vue') },
        { path: 'downloads', name: 'admin-downloads', component: () => import('./pages/admin/DownloadsPage.vue') },
        { path: 'releases', name: 'admin-releases', component: () => import('./pages/admin/ReleasesPage.vue') },
        { path: 'tunnel-domains', name: 'admin-tunnel-domains', component: () => import('./pages/admin/TunnelDomainsPage.vue') },
        { path: ':pathMatch(.*)*', redirect: '/admin' },
      ],
    },
  ],
})

router.beforeEach(async (to) => {
  if (!to.path.startsWith('/admin')) return
  if (!getToken()) {
    if (to.name === 'admin-login') return
    return { name: 'admin-login', query: { redirect: to.fullPath } }
  }
  try {
    const data = await api<{ user: AdminUser }>('/api/admin/me')
    if (data.user.role !== 'admin') {
      setToken(null)
      return { name: 'admin-login' }
    }
    if (to.name === 'admin-login') return { name: 'admin-home' }
  } catch {
    setToken(null)
    if (to.name !== 'admin-login') return { name: 'admin-login', query: { redirect: to.fullPath } }
  }
})

router.afterEach((to) => {
  trackVisit(to.fullPath.split('?')[0] || '/')
})

export default router

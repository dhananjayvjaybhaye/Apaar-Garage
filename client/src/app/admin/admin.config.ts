export const adminAuthApi = '/api/auth/admin';
export const adminDashboardPath = '/admin';
export const adminLoginPath = '/admin/login';
export function adminProductEditorReturn(path: string | null): string | undefined {
  return path && /^\/admin\/products\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path)
    ? path
    : undefined;
}

export const adminCsrfHeader = 'X-Admin-CSRF';
export const warningMs = 2 * 60_000;
export const activityThrottleMs = 60_000;
export const sessionClockMs = 1_000;
export const paisePerRupee = 100;

export const adminNavigation = [
  { path: '/admin', label: 'Dashboard', icon: 'dashboard', permission: 'dashboard.read' },
  { path: '/admin/products', label: 'Products', icon: 'products', permission: 'products.read' },
  { path: '/admin/orders', label: 'Orders', icon: 'orders', permission: 'orders.work' },
  { path: '/admin/returns', label: 'Returns', icon: 'returns', permission: 'returns.work' },
  { path: '/admin/support', label: 'Support', icon: 'support', permission: 'support.work' },
  { path: '/admin/customers', label: 'Customers', icon: 'customers', permission: 'customers.read' },
  { path: '/admin/coupons', label: 'Coupons', icon: 'coupons', permission: 'coupons.manage' },
  { path: '/admin/blocked-contacts', label: 'Blocked contacts', icon: 'blocked', permission: 'blocked-contacts.manage' },
  { path: '/admin/newsletter', label: 'Newsletter', icon: 'newsletter', permission: 'newsletter.read' },
  { path: '/admin/settings', label: 'Settings', icon: 'settings', permission: 'settings.read' },
  { path: '/admin/users', label: 'Admin users', icon: 'users', permission: 'admin-users.manage' },
];

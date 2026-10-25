import { createFileRoute, Navigate } from '@tanstack/react-router';
export const Route = createFileRoute('/auth')({
  head: () => ({ meta: [
    { title: 'الدخول إلى النظام — Valley X' },
    { name: 'description', content: 'دخول موظفي الشركة السياحية إلى حساباتهم.' },
    { property: 'og:title', content: 'الدخول إلى النظام — Valley X' },
    { property: 'og:description', content: 'دخول موظفي الشركة السياحية إلى حساباتهم.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
  ] }),
  component: () => <Navigate to="/login" replace />,
});
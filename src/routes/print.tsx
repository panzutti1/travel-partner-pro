import { createFileRoute, redirect, Outlet } from '@tanstack/react-router';
export const Route = createFileRoute('/print')({
  ssr: false,
  beforeLoad: () => { throw redirect({ to: '/workspace' }); },
  component: Outlet,
});

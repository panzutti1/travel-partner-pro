import { createFileRoute, redirect, Outlet } from '@tanstack/react-router';
export const Route = createFileRoute('/_app')({
  ssr: false,
  beforeLoad: () => { throw redirect({ to: '/workspace' }); },
  component: Outlet,
});

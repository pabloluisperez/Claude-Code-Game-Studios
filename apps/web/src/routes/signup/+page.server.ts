import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { signupSchema } from '@smt/shared/schemas/auth';

export const load: PageServerLoad = ({ locals }) => {
  if (locals.user) redirect(302, '/');
  return {};
};

export const actions: Actions = {
  default: async ({ request, fetch }) => {
    const formData = await request.formData();
    const raw = {
      email: formData.get('email'),
      username: formData.get('username'),
      password: formData.get('password')
    };

    const parsed = signupSchema.safeParse(raw);
    if (!parsed.success) {
      const field = String(parsed.error.errors[0]?.path[0] ?? '');
      if (parsed.error.errors[0]?.message === 'offensive') return fail(400, { error: 'Ese nombre de usuario no está permitido.' });
      const msg: Record<string, string> = {
        email: 'El correo no es válido.',
        username: 'El nombre de usuario debe tener 3–32 caracteres (letras, números, _ o -).',
        password: 'La contraseña debe tener al menos 8 caracteres.',
      };
      return fail(400, { error: msg[field] ?? 'Revisa los datos del formulario.' });
    }

    const res = await fetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parsed.data)
    });

    if (!res.ok) {
      const body = (await res.json()) as { error?: string };
      return fail(res.status, { error: res.status === 409 ? 'Ese correo o nombre de usuario ya está en uso.' : (body.error ?? 'No se pudo crear la cuenta.') });
    }

    redirect(302, '/game');
  }
};

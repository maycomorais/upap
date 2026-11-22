// Supabase Edge Function: admin-alumnos
// Solo la Secretaría puede usarla. Crea alumnos (sin confirmar por correo) y restablece contraseñas.
// Despliegue: ver instrucciones en la respuesta (Dashboard > Edge Functions, "Verify JWT" desactivado,
// la función valida el token y el rol por su cuenta).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

    // 1) ¿Quién llama? Debe ser una Secretaría autenticada
    const jwt = (req.headers.get('Authorization') || '').replace('Bearer ', '')
    const { data: { user } } = await admin.auth.getUser(jwt)
    if (!user) return json({ error: 'No autenticado' }, 401)
    const { data: me } = await admin.from('profiles').select('role').eq('id', user.id).single()
    if (me?.role !== 'secretaria') return json({ error: 'Solo la Secretaría puede hacer esto' }, 403)

    const b = await req.json()

    // 2) Matricular alumno
    if (b.action === 'matricular') {
      const ci = String(b.ci || '').trim()
      const nombre = String(b.nombre || '').trim()
      const password = String(b.password || '')
      if (!/^[0-9]{5,10}$/.test(ci)) return json({ error: 'El CI debe tener entre 5 y 10 dígitos' }, 400)
      if (nombre.length < 3) return json({ error: 'Ingresá el nombre completo' }, 400)
      if (password.length < 6) return json({ error: 'La contraseña debe tener al menos 6 caracteres' }, 400)

      const personal = String(b.email || '').trim().toLowerCase()
      const authEmail = personal.includes('@') ? personal : `${ci}@upap.edu.py`

      const { data: dup } = await admin.from('profiles').select('id').eq('ci', ci).maybeSingle()
      if (dup) return json({ error: 'Ya existe un alumno con ese CI' }, 400)

      // email_confirm: true  ->  queda confirmado, no se envía ningún correo
      const { data, error } = await admin.auth.admin.createUser({ email: authEmail, password, email_confirm: true })
      if (error) return json({ error: error.message }, 400)

      const { error: pe } = await admin.from('profiles').upsert({
        id: data.user.id, role: 'alumno', ci, nombre, email: authEmail,
        carrera: 'Medicina', ingreso: Number(b.ingreso) || new Date().getFullYear(), must_change_password: true,
      })
      if (pe) {
        await admin.auth.admin.deleteUser(data.user.id) // no dejar un usuario a medias
        return json({ error: pe.message }, 400)
      }
      return json({ id: data.user.id, email: authEmail })
    }

    // 3) Restablecer contraseña de un alumno
    if (b.action === 'reset_password') {
      const password = String(b.password || '')
      if (password.length < 6) return json({ error: 'La contraseña debe tener al menos 6 caracteres' }, 400)
      const { error } = await admin.auth.admin.updateUserById(String(b.user_id), { password })
      if (error) return json({ error: error.message }, 400)
      await admin.from('profiles').update({ must_change_password: true }).eq('id', String(b.user_id))
      return json({ ok: true })
    }

    // 4) Crear personal (docente, tesorería, secretaría)
    if (b.action === 'crear_personal') {
      const role = String(b.role || '')
      if (!['docente', 'tesoreria', 'secretaria'].includes(role)) return json({ error: 'Rol inválido' }, 400)
      const ci = String(b.ci || '').trim()
      const nombre = String(b.nombre || '').trim()
      const password = String(b.password || '')
      if (!/^[0-9]{5,10}$/.test(ci)) return json({ error: 'El CI debe tener entre 5 y 10 dígitos' }, 400)
      if (nombre.length < 3) return json({ error: 'Ingresá el nombre completo' }, 400)
      if (password.length < 6) return json({ error: 'La contraseña debe tener al menos 6 caracteres' }, 400)
      const personal = String(b.email || '').trim().toLowerCase()
      const authEmail = personal.includes('@') ? personal : `${ci}@upap.edu.py`
      const { data: dup } = await admin.from('profiles').select('id').eq('ci', ci).maybeSingle()
      if (dup) return json({ error: 'Ya existe un usuario con ese CI' }, 400)
      const { data, error } = await admin.auth.admin.createUser({ email: authEmail, password, email_confirm: true })
      if (error) return json({ error: error.message }, 400)
      const { error: pe } = await admin.from('profiles').upsert({
        id: data.user.id, role, ci, nombre, email: authEmail, must_change_password: true,
      })
      if (pe) { await admin.auth.admin.deleteUser(data.user.id); return json({ error: pe.message }, 400) }
      return json({ id: data.user.id, email: authEmail })
    }

    return json({ error: 'Acción desconocida' }, 400)
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500)
  }
})

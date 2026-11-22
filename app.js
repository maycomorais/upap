// Versión de la aplicación: súbela cada vez que cambies los archivos (evita que el navegador use copias viejas)
const APP_VERSION = '4.2';

// 1. Configuración de Supabase
const SUPABASE_URL = 'https://udmogmypguwszgnxuyys.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_nxP2KnttwCmuNIm0ObEqRQ_Q9zdy0a_';
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

// 2. El usuario escribe su CI; la base devuelve el correo con el que está registrado.
//    (Si escribe un correo, se usa tal cual.)
async function emailDe(ci) {
    if (ci.includes('@')) return ci.toLowerCase();
    const { data } = await supabaseClient.rpc('email_de_ci', { p_ci: ci });
    return (data || `${ci}@upap.edu.py`).toLowerCase();
}

// 2b. Protección contra intentos repetidos: 5 fallos seguidos bloquean el acceso 60 segundos
const LK = 'upap_login_lock';
const lockGet = () => { try { return JSON.parse(localStorage.getItem(LK)) || { n: 0, until: 0 }; } catch (e) { return { n: 0, until: 0 }; } };
const lockSet = (o) => { try { localStorage.setItem(LK, JSON.stringify(o)); } catch (e) {} };
if (new URLSearchParams(location.search).has('expirada')) {
    Swal.fire('Sesión cerrada', 'Tu sesión se cerró por inactividad. Ingresá nuevamente.', 'info');
}

// 3. Login
document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();

    const ci = document.getElementById('user').value.trim();
    const password = document.getElementById('pass').value;
    const btn = document.getElementById('acceder');

    if (!ci || !password) {
        Swal.fire('Error', 'Por favor, complete todos los campos.', 'error');
        return;
    }
    const lk = lockGet();
    if (Date.now() < lk.until) {
        Swal.fire('Demasiados intentos', `Esperá ${Math.ceil((lk.until - Date.now()) / 1000)} segundos antes de intentar de nuevo.`, 'warning');
        return;
    }

    btn.innerHTML = '<i class="mdi mdi-loading mdi-spin"></i> Accediendo...';
    btn.disabled = true;

    try {
        const email = await emailDe(ci);
        const { data: authData, error: authError } = await supabaseClient.auth.signInWithPassword({ email, password });
        if (authError) throw authError;

        const { data: profile, error: profileError } = await supabaseClient
            .from('profiles').select('role').eq('id', authData.user.id).single();
        if (profileError) throw profileError;

        lockSet({ n: 0, until: 0 });
        if (profile.role === 'alumno') {
            window.location.href = 'alumno.html?v=' + APP_VERSION;
        } else if (['secretaria', 'docente', 'tesoreria'].includes(profile.role)) {
            window.location.href = 'secretaria.html?v=' + APP_VERSION;
        } else {
            Swal.fire('Atención', 'Rol no reconocido.', 'warning');
            btn.innerHTML = '<i class="mdi mdi-login"></i> Acceder';
            btn.disabled = false;
        }
    } catch (error) {
        console.error("Erro no login:", error);
        let mensagem = error.message;
        if (mensagem === 'Invalid login credentials') {
            const l = lockGet(); l.n += 1;
            if (l.n >= 5) { l.until = Date.now() + 60000; l.n = 0; }
            lockSet(l);
            mensagem = 'N° de CI o contraseña incorrectos.';
        } else if (mensagem === 'Failed to fetch') {
            mensagem = 'Erro de conexão. Verifique sua internet ou desative bloqueadores de anúncios e tente novamente.';
        }
        Swal.fire('Error de Acceso', mensagem, 'error');
        btn.innerHTML = '<i class="mdi mdi-login"></i> Acceder';
        btn.disabled = false;
    }
});

// 4. Recuperar contraseña
document.getElementById('rec_btn').addEventListener('click', async () => {
    const ci = document.getElementById('rec_ci').value.trim();
    const mail = document.getElementById('rec_email').value.trim().toLowerCase();
    const btn = document.getElementById('rec_btn');
    if (!ci || !mail) { Swal.fire('Atención', 'Completá el N° de documento y el correo.', 'warning'); return; }

    btn.disabled = true;
    try {
        const registrado = await emailDe(ci);
        if (registrado.endsWith('@upap.edu.py')) {
            // Cuenta sin correo personal: no hay a dónde enviar el enlace
            Swal.fire('Sin correo registrado', 'Tu cuenta no tiene un correo registrado. Comunicate con Secretaría para restablecer tu contraseña.', 'info');
        } else {
            if (registrado === mail) {
                const { error } = await supabaseClient.auth.resetPasswordForEmail(registrado, {
                    redirectTo: new URL('restablecer.html', window.location.href).href
                });
                if (error) throw error;
            }
            // Misma respuesta si los datos no coinciden (no revela qué cuentas existen)
            bootstrap.Modal.getInstance(document.getElementById('modal_recuperar_pass'))?.hide();
            Swal.fire('Revisá tu correo', 'Si los datos coinciden con una cuenta, te enviamos un enlace para crear una nueva contraseña.', 'success');
        }
    } catch (err) {
        console.error(err);
        Swal.fire('Error', err.message === 'Failed to fetch' ? 'Error de conexión. Intentá de nuevo.' : err.message, 'error');
    }
    btn.disabled = false;
});

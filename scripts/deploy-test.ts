// Sobe o ambiente de TESTES do Golaço FG de ponta a ponta: banco, Edge Functions, rotinas (pg_cron),
// login por código e a versão web num link público do Expo (EAS Hosting).
//
//   npm run deploy:test                         (tudo)
//   npm run deploy:test -- --replay-data <pasta 648_26763>   (também monta a temporada de testes)
//   npm run deploy:test -- --only web           (só a versão web; ou --only supabase)
//   npm run deploy:test -- --admin voce@exemplo.com          (dá acesso às telas de admin)
//   npm run deploy:test -- --only supabase --test-user fulano (conta com senha TEST_USER_PASSWORD, já admin)
//
// Só precisa de duas chaves do Supabase, num arquivo .env.deploy (fora do git) ou no ambiente:
//   SUPABASE_ACCESS_TOKEN  token pessoal (supabase.com > Account > Access Tokens)
//   SUPABASE_PROJECT_REF   id do projeto (o "xxxx" de https://xxxx.supabase.co)
// Opcionais: EXPO_TOKEN (senão, rode `npx eas-cli login` antes), EAS_DEV_DOMAIN (padrão
// golaco-fg-testes → https://golaco-fg-testes.expo.app), SPORTMONKS_API_TOKEN, EXPO_ACCESS_TOKEN.
//
// Passo a passo e o que fica manual: docs/deploy-testes.md. Nunca rode isto contra a produção.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// `npm run` sempre roda na raiz do projeto.
const ROOT = process.cwd();
if (!existsSync(join(ROOT, 'supabase/config.jsonc'))) throw new Error('Rode na raiz do projeto: npm run deploy:test');
const isWindows = process.platform === 'win32';

type Args = {
  only: 'all' | 'supabase' | 'web';
  replayData?: string;
  replayArgs: string[];
  admin?: string;
  testUser?: string;
};

function parseArgs(argv: string[]): Args {
  const args: Args = { only: 'all', replayArgs: [] };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = () => {
      const v = argv[++i];
      if (!v) throw new Error(`Falta o valor de ${flag}.`);
      return v;
    };
    if (flag === '--only') {
      const v = value();
      if (v !== 'supabase' && v !== 'web') throw new Error('--only aceita supabase ou web.');
      args.only = v;
    } else if (flag === '--replay-data') args.replayData = value();
    else if (flag === '--replay-start') args.replayArgs.push('--start', value());
    else if (flag === '--replay-reset') args.replayArgs.push('--reset');
    else if (flag === '--admin') args.admin = value();
    else if (flag === '--test-user') args.testUser = value();
    else throw new Error(`Opção desconhecida: ${flag}`);
  }
  return args;
}

/** Lê .env.deploy (KEY=valor por linha) sem sobrescrever o que já está no ambiente. */
function loadDeployEnv() {
  const file = join(ROOT, '.env.deploy');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trimStart().startsWith('#')) continue;
    const value = m[2]!.replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[m[1]!] === undefined) process.env[m[1]!] = value;
  }
}

function required(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`Defina ${name} no .env.deploy ou no ambiente (veja docs/deploy-testes.md).`);
  return v;
}

function step(title: string) {
  console.log(`\n▶ ${title}`);
}

/** Roda um comando mostrando a saída. Segredos vão por variável de ambiente, nunca na linha. */
function run(cmd: string, args: string[], env: NodeJS.ProcessEnv = {}, capture = false): string {
  const result = spawnSync(cmd, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: capture ? ['inherit', 'pipe', 'inherit'] : 'inherit',
    encoding: 'utf8',
    shell: isWindows, // npx é npx.cmd no Windows
  });
  if (result.status !== 0) {
    throw new Error(`Falhou: ${cmd} ${args.join(' ')} (código ${result.status ?? result.signal})`);
  }
  return capture ? result.stdout : '';
}

const supabaseCli = (args: string[], capture = false) => run('npx', ['supabase', ...args], {}, capture);

function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/** Executa SQL no projeto como postgres, por arquivo temporário (segredos fora da linha de comando). */
function runSql(sql: string) {
  const dir = mkdtempSync(join(tmpdir(), 'golaco-'));
  const file = join(dir, 'query.sql');
  try {
    writeFileSync(file, sql, { mode: 0o600 });
    supabaseCli(['db', 'query', '--remote', '--yes', '-f', file]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

type ApiKey = { name?: string; type?: string; api_key?: string };

function fetchKeys(): { publicKey: string; serviceRoleKey: string } {
  const out = supabaseCli(['projects', 'api-keys', '--reveal', '--output', 'json'], true);
  // A CLI pode escrever avisos junto: pega só a lista JSON.
  const keys = JSON.parse(out.slice(out.indexOf('['), out.lastIndexOf(']') + 1)) as ApiKey[];
  const publicKey =
    keys.find((k) => k.type === 'publishable')?.api_key ?? keys.find((k) => k.name === 'anon')?.api_key;
  // As Edge Functions comparam com SUPABASE_SERVICE_ROLE_KEY, que é a service_role (JWT).
  const serviceRoleKey = keys.find((k) => k.name === 'service_role')?.api_key;
  if (!publicKey || !serviceRoleKey) {
    throw new Error(
      'Não achei a chave pública e a service_role do projeto. Confira em Project Settings > API Keys ' +
        'se as chaves "legacy" (anon e service_role) estão ativas.',
    );
  }
  return { publicKey, serviceRoleKey };
}

async function patchAuthConfig(ref: string, token: string, webUrl: string) {
  const template = readFileSync(join(ROOT, 'supabase/templates/email-code.html'), 'utf8');
  const subject = 'Seu código para entrar no Golaço FG';
  const base = {
    site_url: webUrl,
    // Também os endereços de cada publicação (https://<sub>--<id>.expo.app), para testar antes do cache do CDN virar.
    uri_allow_list: [`${webUrl}/**`, webUrl.replace('.expo.app', '--*.expo.app/**'), 'golacofg://**', 'exp://**'].join(','),
    mailer_otp_length: 6,
    mailer_otp_exp: 3600,
  };
  const patch = (body: object) =>
    fetch(`https://api.supabase.com/v1/projects/${ref}/config/auth`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  let response = await patch({
    ...base,
    mailer_subjects_magic_link: subject,
    mailer_templates_magic_link_content: template,
    mailer_subjects_confirmation: subject,
    mailer_templates_confirmation_content: template,
    // Com SMTP próprio dá para subir o limite padrão de e-mails por hora (testes com amigos).
    rate_limit_email_sent: 100,
  });
  // No plano grátis, o Supabase só deixa trocar o modelo de e-mail com SMTP próprio configurado.
  // Sem SMTP o Supabase responde 400 (entitlement_required, modelo) ou 401 ("Custom SMTP required", limite).
  if (
    (response.status === 400 || response.status === 401) &&
    /entitlement|Custom SMTP required/.test(await response.clone().text())
  ) {
    console.warn(
      '⚠ O Supabase não deixou trocar o modelo de e-mail (precisa de SMTP próprio no plano grátis).\n' +
        '  O e-mail de login sai com o modelo padrão (link, sem o código de 6 dígitos) e com limite baixo por hora.\n' +
        '  Configure em Authentication > SMTP Settings e rode de novo: npm run deploy:test -- --only supabase',
    );
    response = await patch(base);
  }
  if (!response.ok) {
    throw new Error(`Supabase recusou a configuração de login (${response.status}): ${await response.text()}`);
  }
}

function hasNpmScript(name: string): boolean {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
  return Boolean(pkg.scripts?.[name]);
}

/**
 * Conta de teste com usuário e senha (login "Entrar com senha", só no ambiente de testes).
 * Usuário sem "@" vira <usuario>@teste.golacofg, como no app. A senha vem de TEST_USER_PASSWORD.
 */
async function upsertTestUser(projectUrl: string, serviceRoleKey: string, user: string): Promise<string> {
  const password = required('TEST_USER_PASSWORD');
  const login = user.trim().toLowerCase();
  const email = login.includes('@') ? login : `${login}@teste.golacofg`;
  const headers = { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}`, 'Content-Type': 'application/json' };
  const body = { email, password, email_confirm: true, user_metadata: { name: login.split('@')[0] } };

  const created = await fetch(`${projectUrl}/auth/v1/admin/users`, { method: 'POST', headers, body: JSON.stringify(body) });
  if (created.ok) return email;
  const text = await created.text();
  if (!/already|exists|registered/i.test(text)) throw new Error(`Não consegui criar ${email} (${created.status}): ${text}`);

  // Já existe: troca a senha.
  for (let page = 1; page <= 20; page++) {
    const list = await fetch(`${projectUrl}/auth/v1/admin/users?page=${page}&per_page=200`, { headers });
    const { users } = (await list.json()) as { users?: { id: string; email?: string }[] };
    if (!users?.length) break;
    const found = users.find((u) => u.email?.toLowerCase() === email);
    if (found) {
      const updated = await fetch(`${projectUrl}/auth/v1/admin/users/${found.id}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ password, email_confirm: true }),
      });
      if (!updated.ok) throw new Error(`Não consegui trocar a senha de ${email}: ${await updated.text()}`);
      return email;
    }
  }
  throw new Error(`${email} existe mas não foi encontrado na lista de usuários.`);
}

async function deploySupabase(args: Args, ref: string, token: string, webUrl: string) {
  step('Ligando este repositório ao projeto Supabase');
  supabaseCli(['link', '--project-ref', ref]);

  step('Aplicando as migrações do banco');
  supabaseCli(['db', 'push', '--remote', '--yes']);

  step('Publicando as Edge Functions (sem Docker)');
  supabaseCli(['functions', 'deploy', '--use-api', '--yes']);

  const optionalSecrets = ['SPORTMONKS_API_TOKEN', 'EXPO_ACCESS_TOKEN'].filter((k) => process.env[k]);
  if (optionalSecrets.length) {
    step(`Gravando segredos das funções: ${optionalSecrets.join(', ')}`);
    const dir = mkdtempSync(join(tmpdir(), 'golaco-'));
    const file = join(dir, 'secrets.env');
    try {
      writeFileSync(file, optionalSecrets.map((k) => `${k}=${process.env[k]}`).join('\n'), { mode: 0o600 });
      supabaseCli(['secrets', 'set', '--env-file', file, '--yes']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  const { serviceRoleKey } = fetchKeys();
  const projectUrl = `https://${ref}.supabase.co`;

  step('Guardando no Vault o endereço e a chave usados pelas rotinas');
  runSql(`
do $$
declare
  v_items text[][] := array[
    array['project_url', ${sqlString(projectUrl)}],
    array['service_role_key', ${sqlString(serviceRoleKey)}]
  ];
  v_id uuid;
begin
  for i in 1 .. array_length(v_items, 1) loop
    select id into v_id from vault.secrets where name = v_items[i][1];
    if v_id is null then
      perform vault.create_secret(v_items[i][2], v_items[i][1]);
    else
      perform vault.update_secret(v_id, v_items[i][2]);
    end if;
  end loop;
end $$;`);

  const cronFile = join(ROOT, 'supabase/setup/cron.sql');
  if (existsSync(cronFile)) {
    step('Agendando as rotinas (pg_cron): mercado, parciais, consolidação e avisos');
    runSql(readFileSync(cronFile, 'utf8'));
  } else {
    console.warn('⚠ supabase/setup/cron.sql não existe nesta versão (vem do PR do motor). Rotinas não agendadas.');
  }

  step('Configurando o login por código de 6 dígitos e o endereço do site');
  await patchAuthConfig(ref, token, webUrl);

  if (args.replayData) {
    if (hasNpmScript('test-env:replay')) {
      step('Montando a temporada de testes (replay de 2026)');
      run('npm', ['run', 'test-env:replay', '--', '--data', args.replayData, ...args.replayArgs], {
        SUPABASE_URL: projectUrl,
        SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey,
      });
    } else {
      console.warn('⚠ O comando test-env:replay ainda não existe nesta versão (vem do PR do motor).');
    }
  }

  if (args.testUser) {
    step(`Criando a conta de teste ${args.testUser} (usuário e senha)`);
    const email = await upsertTestUser(projectUrl, serviceRoleKey, args.testUser);
    args.admin ??= email;
  }

  if (args.admin) {
    step(`Dando acesso de admin a ${args.admin}`);
    runSql(`
insert into public.app_admins (user_id)
select id from auth.users where lower(email) = lower(${sqlString(args.admin)})
on conflict do nothing;
do $$ begin
  if not exists (select 1 from auth.users where lower(email) = lower(${sqlString(args.admin)})) then
    raise warning 'Esse e-mail ainda não tem conta: entre no app uma vez e rode de novo com --admin.';
  end if;
end $$;`);
  }
}

function deployWeb(ref: string, webUrl: string, devDomain: string) {
  const appJson = JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8')) as {
    expo: { extra?: { eas?: { projectId?: string } } };
  };
  if (!appJson.expo.extra?.eas?.projectId) {
    step('Criando o projeto no Expo (EAS) e gravando o projectId no app.json');
    run('npx', ['eas-cli@latest', 'init', '--non-interactive', '--force']);
    console.log('  → Faça commit do app.json: o projectId também serve para os avisos push.');
  }

  const { publicKey } = fetchKeys();

  step('Gerando a versão web');
  run('npx', ['expo', 'export', '--platform', 'web', '--clear'], {
    EXPO_PUBLIC_SUPABASE_URL: `https://${ref}.supabase.co`,
    EXPO_PUBLIC_SUPABASE_KEY: publicKey,
    EXPO_PUBLIC_INVITE_BASE_URL: webUrl,
    // Login com usuário e senha (só testes; contas criadas com --test-user).
    EXPO_PUBLIC_TEST_LOGIN: '1',
  });

  step('Publicando no EAS Hosting');
  run('npx', ['eas-cli@latest', 'deploy', '--prod', '--non-interactive', '--dev-domain', devDomain]);
  console.log(`\n✔ Versão web publicada. Endereço fixo: ${webUrl}`);
  console.log('  O CDN do EAS guarda as páginas por até 1 hora: o endereço fixo pode mostrar a versão anterior');
  console.log('  nesse intervalo. Para conferir na hora, use o "Deployment URL" mostrado acima.');
}

async function main() {
  loadDeployEnv();
  const args = parseArgs(process.argv.slice(2));
  const ref = required('SUPABASE_PROJECT_REF');
  const token = required('SUPABASE_ACCESS_TOKEN');
  const devDomain = process.env.EAS_DEV_DOMAIN?.trim() || 'golaco-fg-testes';
  const webUrl = `https://${devDomain}.expo.app`;

  if (args.only !== 'web') await deploySupabase(args, ref, token, webUrl);
  if (args.only !== 'supabase') deployWeb(ref, webUrl, devDomain);

  console.log('\nPronto. Falta só o que é manual (login Google/Apple): veja docs/deploy-testes.md.');
}

main().catch((error: unknown) => {
  console.error(`\n✖ ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});

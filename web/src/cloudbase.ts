import cloudbase from "@cloudbase/js-sdk";

const envId = import.meta.env.VITE_CLOUDBASE_ENV_ID?.trim();
const publishableKey = import.meta.env.VITE_CLOUDBASE_PUBLISHABLE_KEY?.trim();

export const cloudbaseConfigured = Boolean(envId);

const app = envId
  ? cloudbase.init({
      env: envId,
      region: import.meta.env.VITE_CLOUDBASE_REGION || "ap-shanghai",
      ...(publishableKey ? { accessKey: publishableKey } : {}),
      auth: { detectSessionInUrl: true },
    } as any)
  : null;

export const auth = app ? app.auth({ persistence: "local" } as any) : null;

export async function hasViewerSession(): Promise<boolean> {
  if (!auth) return false;
  const result = await (auth as any).getSession();
  if (result?.error || !result?.data?.session || !result?.data?.user) return false;
  return result.data.user.is_anonymous !== true;
}

export async function viewerAccessToken(): Promise<string> {
  if (!auth) throw new Error("CloudBase 尚未配置。");
  const result = await (auth as any).getAccessToken();
  if (!result?.accessToken) throw new Error("登录状态已失效，请重新登录。");
  return result.accessToken as string;
}

export async function signOut(): Promise<void> {
  if (auth) await (auth as any).signOut();
}

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  App as McpApp,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import type { OpenSlideReaderPayload } from '../../shared/types';

export interface HostCaps {
  serverTools: boolean;
  message: boolean;
  updateModelContext: boolean;
}

export function useMcpApp(onNavigate: (payload: OpenSlideReaderPayload) => void) {
  const appRef = useRef<McpApp | null>(null);
  const onNavigateRef = useRef(onNavigate);
  onNavigateRef.current = onNavigate;

  const [connected, setConnected] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [caps, setCaps] = useState<HostCaps>({
    serverTools: false,
    message: false,
    updateModelContext: false,
  });
  const [connectError, setConnectError] = useState<string | null>(null);

  useEffect(() => {
    const app = new McpApp({ name: '课件学习助手', version: '0.1.0' }, {});
    appRef.current = app;

    app.ontoolinput = ({ arguments: args }) => {
      if (args && Object.keys(args).length > 0) {
        onNavigateRef.current(args as unknown as OpenSlideReaderPayload);
      }
    };

    app.ontoolresult = (result) => {
      if (result.structuredContent) {
        onNavigateRef.current(result.structuredContent as unknown as OpenSlideReaderPayload);
      }
    };

    app.onhostcontextchanged = (ctx) => {
      if (ctx.theme) {
        setTheme(ctx.theme === 'dark' ? 'dark' : 'light');
        applyDocumentTheme(ctx.theme);
      }
      if (ctx.styles?.variables) {
        applyHostStyleVariables(ctx.styles.variables);
      }
    };

    (async () => {
      try {
        await app.connect();
        setConnected(true);

        const ctx = app.getHostContext();
        if (ctx?.theme) {
          setTheme(ctx.theme === 'dark' ? 'dark' : 'light');
          applyDocumentTheme(ctx.theme);
        }
        if (ctx?.styles?.variables) {
          applyHostStyleVariables(ctx.styles.variables);
        }

        const rawCaps = app.getHostCapabilities() as Record<string, unknown> | undefined;
        setCaps({
          serverTools: Boolean(rawCaps?.serverTools),
          message: Boolean(rawCaps?.message),
          updateModelContext: Boolean(rawCaps?.updateModelContext),
        });
      } catch (e) {
        setConnectError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, []);

  const callTool = useCallback(
    async <T = Record<string, unknown>>(
      name: string,
      args: Record<string, unknown> = {}
    ): Promise<T> => {
      const app = appRef.current;
      if (!app) throw new Error('MCP App not initialized');
      const res = await app.callServerTool({ name, arguments: args });
      if (res.isError) {
        const msg =
          res.content?.find((c) => c.type === 'text' && 'text' in c)?.text ||
          `Tool ${name} failed`;
        throw new Error(String(msg));
      }
      return (res.structuredContent ?? {}) as T;
    },
    []
  );

  const sendMessage = useCallback(async (text: string) => {
    const app = appRef.current;
    if (!app) throw new Error('MCP App not initialized');
    await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text }],
    });
  }, []);

  const updateModelContext = useCallback(
    async (text: string, resourceLink?: { uri: string; name: string; description?: string }) => {
      const app = appRef.current;
      if (!app) throw new Error('MCP App not initialized');
      const content: Array<
        | { type: 'text'; text: string }
        | { type: 'resource_link'; uri: string; name: string; description?: string; mimeType?: string }
      > = [{ type: 'text', text }];

      if (resourceLink) {
        content.push({
          type: 'resource_link',
          uri: resourceLink.uri,
          name: resourceLink.name,
          description: resourceLink.description,
          mimeType: 'text/plain',
        });
      }

      await app.updateModelContext({ content });
    },
    []
  );

  return {
    connected,
    theme,
    caps,
    connectError,
    callTool,
    sendMessage,
    updateModelContext,
  };
}

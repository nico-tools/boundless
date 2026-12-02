import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Code2, List, RefreshCw, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader, CardDescription, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';

const KINDS = [
  { key: 'suffix', label: '后缀', prefix: '+', placeholder: 'google.com', hint: '+google.com 匹配该域名及全部子域' },
  { key: 'exact', label: '精确', prefix: '=', placeholder: 'example.com', hint: '=example.com 只匹配这一个域名' },
  { key: 'keyword', label: '关键词', prefix: '~', placeholder: 'google', hint: '~google 匹配域名中包含该关键词的目标' },
  { key: 'ip', label: 'IP', prefix: 'ip:', placeholder: '1.2.3.4', hint: 'ip:1.2.3.4 匹配单个 IP' },
  { key: 'cidr', label: 'IP 段', prefix: 'cidr:', placeholder: '10.0.0.0/8', hint: 'cidr:10.0.0.0/8 匹配整个网段' },
  { key: 'geosite', label: '域名分类', prefix: 'geosite:', placeholder: 'google', hint: 'geosite:google 使用域名分类，需要 geosite.dat' },
  { key: 'geoip', label: 'IP 分类', prefix: 'geoip:', placeholder: 'us', hint: 'geoip:us 使用 IP 分类，需要 geoip.dat' },
  { key: 'direct', label: '强制直连', prefix: 'direct:', placeholder: '+.corp.example.com', hint: 'direct:+xxx 强制直连，优先级高于代理规则，适合内部服务' },
];

const PREFIX_RE = /^(\+|=|~|ip:|cidr:|geosite:|geoip:|direct:)/i;
const isRule = (it) => it.kind !== 'note' && it.kind !== 'blank';

function parseRule(line) {
  for (const k of KINDS) {
    if (line.startsWith(k.prefix)) return { kind: k.key, value: line.slice(k.prefix.length), enabled: true };
  }
  return { kind: 'raw', value: line, enabled: true };
}

function parseWhitelist(text) {
  return String(text || '').split('\n').map((line) => {
    if (!line.trim()) return { kind: 'blank', value: '', enabled: true };
    if (line.trimStart().startsWith('#')) {
      const body = line.replace(/^\s*#\s?/, '');
      if (PREFIX_RE.test(body)) return { ...parseRule(body), enabled: false };
      return { kind: 'note', value: body, enabled: true };
    }
    return parseRule(line);
  });
}

function serializeWhitelist(items) {
  return items.map((it) => {
    if (it.kind === 'blank') return '';
    if (it.kind === 'note') return '# ' + it.value;
    const k = KINDS.find((x) => x.key === it.kind);
    return (it.enabled ? '' : '# ') + (k ? k.prefix : '') + it.value;
  }).join('\n');
}

export default function WhitelistEditor({ content, onSave, onReload }) {
  const [text, setText] = useState(content || '');
  const [savedText, setSavedText] = useState(content || '');
  const [mode, setMode] = useState('visual');
  const [showNotes, setShowNotes] = useState(false);
  const [kind, setKind] = useState('suffix');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setText(content || '');
    setSavedText(content || '');
  }, [content]);

  const items = useMemo(() => parseWhitelist(text), [text]);
  const entries = useMemo(() => items.map((it, idx) => ({ it, idx })), [items]);
  const ruleEntries = useMemo(() => entries.filter(({ it }) => isRule(it)), [entries]);
  const notes = useMemo(() => entries.filter(({ it }) => !isRule(it)), [entries]);
  const rules = useMemo(() => items.filter(isRule), [items]);
  const activeCount = rules.filter((r) => r.enabled).length;
  const dirty = text !== savedText;
  const selected = KINDS.find((k) => k.key === kind) || KINDS[0];

  const mutate = useCallback((fn) => {
    setText((cur) => serializeWhitelist(fn(parseWhitelist(cur))));
  }, []);

  const addRule = () => {
    const v = value.trim();
    if (!v) return;
    mutate((list) => [...list, { kind, value: v, enabled: true }]);
    setValue('');
  };
  const removeAt = (idx) => mutate((list) => list.filter((_, i) => i !== idx));
  const toggleAt = (idx) => mutate((list) => list.map((it, i) => (i === idx ? { ...it, enabled: !it.enabled } : it)));

  const handleSave = async () => {
    setBusy(true);
    try {
      const ok = await onSave(text);
      if (ok !== false) setSavedText(text);
    } finally { setBusy(false); }
  };

  const handleReload = async () => {
    setBusy(true);
    try {
      const next = await onReload();
      if (next == null) return;
      setText(next);
      setSavedText(next);
    } finally { setBusy(false); }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-4">
        <CardDescription>仅命中规则的目标走代理，其余直连</CardDescription>
        <div className="flex shrink-0 gap-1.5">
          <Button variant="ghost" size="sm" onClick={handleReload} disabled={busy}>
            <RefreshCw className="h-4 w-4" />重新载入
          </Button>
          <Button size="sm" onClick={handleSave} disabled={!dirty || busy}>保存并生效</Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/30 px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant="secondary">{rules.length} 条规则</Badge>
            <span className="text-muted-foreground">{activeCount} 条启用 · {rules.length - activeCount} 条禁用</span>
            {dirty && <Badge variant="outline" className="border-amber-700/70 text-amber-400">未保存</Badge>}
          </div>
          <div className="flex gap-1">
            <Button variant={mode === 'visual' ? 'secondary' : 'ghost'} size="sm" onClick={() => setMode('visual')}>
              <List className="h-4 w-4" />规则列表
            </Button>
            <Button variant={mode === 'raw' ? 'secondary' : 'ghost'} size="sm" onClick={() => setMode('raw')}>
              <Code2 className="h-4 w-4" />文本编辑
            </Button>
          </div>
        </div>

        {mode === 'visual' ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={kind} onValueChange={setKind}>
                <SelectTrigger className="w-[128px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {KINDS.map((k) => <SelectItem key={k.key} value={k.key}>{k.label}</SelectItem>)}
                </SelectContent>
              </Select>
              <Input
                value={value}
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addRule(); } }}
                placeholder={selected.placeholder}
                className="min-w-[160px] flex-1 font-mono text-sm"
              />
              <Button size="sm" onClick={addRule} disabled={!value.trim()}>
                <Plus className="h-4 w-4" />添加
              </Button>
            </div>
            <p className="-mt-1 text-xs text-muted-foreground">{selected.hint}，回车快速添加。</p>

            <div className="overflow-hidden rounded-lg border">
              <ScrollArea className="h-[360px]">
                <div className="p-1">
                  {ruleEntries.map(({ it, idx }) => {
                    const k = KINDS.find((x) => x.key === it.kind);
                    return (
                      <div key={idx} className={cn('group flex items-center gap-2 rounded px-2 py-1.5 hover:bg-muted/40', !it.enabled && 'opacity-60')}>
                        <Switch checked={it.enabled} onCheckedChange={() => toggleAt(idx)} aria-label={it.enabled ? '禁用规则' : '启用规则'} />
                        <Badge variant="outline" className="w-[72px] shrink-0 justify-center font-normal text-[11px]">{k ? k.label : '原样'}</Badge>
                        <code className="min-w-0 flex-1 truncate text-sm">{it.enabled ? '' : '# '}{k ? k.prefix : ''}{it.value}</code>
                        <Button variant="ghost" size="icon" className="h-6 w-6 opacity-40 hover:opacity-100" onClick={() => removeAt(idx)} aria-label="删除规则">
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </ScrollArea>
              {notes.length > 0 && (
                <div className="border-t">
                  <button
                    type="button"
                    onClick={() => setShowNotes((v) => !v)}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground"
                  >
                    <ChevronRight className={cn('h-3.5 w-3.5 transition-transform', showNotes && 'rotate-90')} />
                    文件注释与空行（{notes.length} 条）
                  </button>
                  {showNotes && (
                    <div className="border-t p-1">
                      {notes.map(({ it, idx }) => {
                        if (it.kind === 'blank') return <div key={idx} className="h-2" />;
                        return (
                          <div key={idx} className="group flex items-center gap-2 rounded px-2 py-1.5 hover:bg-muted/40">
                            <span className="w-8 shrink-0" />
                            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground"># {it.value}</span>
                            <Button variant="ghost" size="icon" className="h-6 w-6 opacity-40 hover:opacity-100" onClick={() => removeAt(idx)} aria-label="删除注释">
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              开关对应注释 / 取消注释，改动不会立即生效，点「保存并生效」写入并热重载内核。复杂规则可切到「文本编辑」。
            </p>
          </>
        ) : (
          <>
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              spellCheck={false}
              className="min-h-[360px] font-mono text-xs leading-relaxed"
            />
            <p className="text-xs leading-relaxed text-muted-foreground">
              每行一条：<code className="rounded bg-muted px-1 py-0.5">+域名</code>（含子域） ·
              <code className="rounded bg-muted px-1 py-0.5">=域名</code>（精确） ·
              <code className="rounded bg-muted px-1 py-0.5">~关键词</code> ·
              <code className="rounded bg-muted px-1 py-0.5">ip:</code> ·
              <code className="rounded bg-muted px-1 py-0.5">cidr:</code> ·
              <code className="rounded bg-muted px-1 py-0.5">geosite:</code> ·
              <code className="rounded bg-muted px-1 py-0.5">direct:</code>（强制直连）。<code className="rounded bg-muted px-1 py-0.5">#</code> 开头为注释或禁用规则。
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

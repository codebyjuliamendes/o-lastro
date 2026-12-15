import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { Field } from '../src/app/ui/kit';

const html = (n: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(n);

describe('Field: dica e erro ligados ao controle', () => {
  it('sem dica nem erro não acrescenta aria', () => {
    const h = html(<Field label="Nome">{(id) => <input id={id} />}</Field>);
    assert.ok(!h.includes('aria-describedby'));
    assert.ok(!h.includes('aria-invalid'));
  });

  it('a dica vira aria-describedby do controle', () => {
    const h = html(<Field label="Nome" hint="Como no documento">{(id) => <input id={id} />}</Field>);
    const m = /aria-describedby="([^"]+)"/.exec(h);
    assert.ok(m, 'controle sem aria-describedby');
    assert.ok(h.includes(`id="${m[1]}"`), 'a dica precisa ter o id referenciado');
    assert.ok(!h.includes('aria-invalid'));
  });

  it('o erro marca aria-invalid e é o texto descrito', () => {
    const h = html(
      <Field label="Nome" hint="Como no documento" error="Informe o nome">
        {(id) => <input id={id} />}
      </Field>,
    );
    assert.ok(h.includes('aria-invalid="true"'));
    const m = /aria-describedby="([^"]+)"/.exec(h);
    assert.ok(m);
    assert.match(h, new RegExp(`id="${m[1]}"[^>]*role="alert"[^>]*>Informe o nome`));
    assert.ok(!h.includes('Como no documento'), 'com erro a dica some');
  });

  it('preserva aria-describedby que o chamador já tinha', () => {
    const h = html(
      <Field label="Nome" error="Erro">
        {(id) => <input id={id} aria-describedby="externo" />}
      </Field>,
    );
    assert.match(h, /aria-describedby="externo [^"]+"/);
  });

  it('controle que não é elemento HTML nativo fica como veio', () => {
    const Custom = ({ id }: { id: string }) => <input id={id} />;
    const h = html(
      <Field label="Nome" error="Erro">
        {(id) => <Custom id={id} />}
      </Field>,
    );
    assert.ok(!h.includes('aria-invalid'));
  });
});

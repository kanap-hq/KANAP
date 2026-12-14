import ts from 'typescript';
import { expect, it } from 'vitest';

const sources = import.meta.glob<string>(['../**/*.tsx', '!../**/*.test.tsx'], {
  query: '?raw', import: 'default', eager: true,
});

// PageHeader, dialogs and other business components have legitimate title props.
const triggers = new Set([
  'Box', 'Button', 'ButtonBase', 'Chip', 'IconButton', 'Link', 'MLink', 'RouterLink',
  'ListItem', 'ListItemButton', 'MenuItem', 'Stack', 'TableCell', 'TableRow', 'Typography',
]);

it('uses themed hover text on DOM elements and visual controls', () => {
  const native: string[] = [];
  for (const [file, text] of Object.entries(sources)) {
    if (!text.includes('title')) continue;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    function inspect(node: ts.Node) {
      const report = () => native.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
      if (ts.isJsxAttribute(node) && node.name.getText() === 'title' && node.initializer?.getText() !== '{undefined}') {
        const tag = node.parent.parent.tagName.getText();
        if (/^[a-z]/.test(tag) || triggers.has(tag)) report();
      }
      if (ts.isJsxAttribute(node) && node.name.getText() === 'inputProps' && node.initializer && ts.isJsxExpression(node.initializer)) {
        const props = node.initializer.expression;
        if (props && ts.isObjectLiteralExpression(props) && props.properties.some((p) => p.name?.getText() === 'title')) report();
      }
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
        && ts.isPropertyAccessExpression(node.left) && node.left.name.text === 'title'
        && node.left.expression.getText() !== 'document') report();
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
        && node.expression.name.text === 'setAttribute' && node.arguments[0]
        && ts.isStringLiteral(node.arguments[0]) && node.arguments[0].text === 'title') report();
      ts.forEachChild(node, inspect);
    }
    inspect(source);
  }
  expect(native).toEqual([]);
});

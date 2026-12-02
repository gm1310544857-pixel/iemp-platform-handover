# Packaging Workbench UI Design

## Goal

Reorganize the existing shell-carton, tank-assembly-carton, and board-box pages into a responsive engineering workbench without changing calculation engines, request/result types, validation, or 3D rendering and controls.

## Chosen approach

Use a shared visual frame expressed through the existing page and form class names, plus one small presentational `ResultTabs` component. This keeps each module’s calculation state and domain components intact while giving all three pages the same parameter-console and result-workbench experience.

## Layout

At desktop widths, the page is centered at 1560 px maximum with a 360 px sticky parameter console and a fluid result workbench. The console has an internally scrolling form body and an always-visible submit action. At 1120 px and below, the columns stack and the console returns to normal document flow.

## Parameter console

Each form retains every current input and its existing label/ARIA wiring. Native `details/summary` groups provide keyboard-operable disclosure: 基础信息 is open by default, while 间隙参数, 箱体结构, and 高级约束 start collapsed when applicable. Existing finer-grained advanced controls remain inside their corresponding group.

## Results

Before a calculation, the workbench shows a useful empty state. After a calculation, the order is: recommendation overview, existing 3D presentation, then keyboard-operable result tabs. The tabs hold the existing detailed result, candidate list, validation material, export actions, and drawings as appropriate. Empty candidate states explain that no feasible candidate met the current inputs.

## Visual and accessibility rules

The palette is light gray canvas, white cards, and navy emphasis; cards use 12 px corners and 16–24 px rhythm. Focus-visible outlines are consistently supplied. Existing 3D children are not modified; their parent stages are limited to 420–500 px under normal layouts while expanded views retain their existing behavior.

## Verification

Add component tests for tabs, groups, no-result guidance, and preservation of entered values after generation. Add an E2E layout assertion for desktop sticky sizing, responsive stacking/no overflow, and the three packaging module flows. Run the focused test suite, full unit suite, E2E layout spec, and production build.

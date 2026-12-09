(* Cross-stage persistence (CSP).  Which names MetaOCaml N153 CSPs, observed by
   printing the generated code with `metaocaml` on 2026-12-08:
     .<((csp_f_4 3) + (csp_square_3 2)) + (csp_g_2 0)>.
     .<Stdlib.List.map Stdlib.succ [1; 2]>.
     .<fun x_1 -> x_1 + 1>.
   So f, n (inlined as 3), square and M.g are CSP'd; List.map, succ and the
   shadowed x are not. *)

(* A same-file top-level function: CSP'd when used inside a quote. *)
let square x = x * x

(* A same-file submodule member: CSP'd too. *)
module M = struct
  let g y = y + 1
end

(* Local bindings: an int and a function, both CSP'd. *)
let local_csp () =
  let n = 3 in
  let f z = z * 2 in
  .< f n + square 2 + M.g 0 + let x = 1 in x >.

(* Names from other compilation units are never CSP'd. *)
let external_names = .< List.map succ [1; 2] >.

(* The inner x shadows the outer one, so it is not CSP. *)
let x = 10
let shadowed = .< fun x -> x + 1 >.

let () =
  Format.printf "%a@." Codelib.print_code (local_csp ());
  Format.printf "%a@." Codelib.print_code external_names;
  Format.printf "%a@." Codelib.print_code shadowed;
  ignore x

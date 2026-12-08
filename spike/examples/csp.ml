(* Cross-stage persistence: [k] is bound at stage 0 and used inside a quote. *)
let add_k k = .< fun y -> y + k >.

let f x = .< x + .~(let g c = c in g .<1>.) >.

let () = print_endline "csp ok"

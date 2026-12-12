(* Nested quotes reach stage 2; escape-in-escape returns to stage 0. *)
let csp = 1
(* CSP - note highlighting for lifting vs receiving *)
let () = .<42 * csp>.
(* passthrough-CSP - note highlighting when lifting AND receiving *)
let () = .<42 * .<42 * csp>.>.

let one = .<1>.
let a = .<.~.<10>. * .~one + 1>.
let two = .< .< 1 + 2 >. >.

let mixed a =
  .< fun b ->
       .< b + .~(.< .~a + 1 >.) >. >.

let deep x = .< .< .~(.~x) >. >.

let () = print_endline "nested ok"


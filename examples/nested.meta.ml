(* Nested quotes reach stage 2; escape-in-escape returns to stage 0. *)
let o = 1
let () = .<.<o>.>.
let one = .<1>.
let a = .<.~.<10>. * .~one + 1>.
let two = .< .< 1 + 2 >. >.

let mixed a =
  .< fun b ->
       .< b + .~(.< .~a + 1 >.) >. >.

let deep x = .< .< .~(.~x) >. >.

let () = print_endline "nested ok"


org 100h
db "abc", 0Dh, 0Ah,
db 1, 2,
db 5
dw 1, 2,
dw 5 dup(1),
db 2 dup(1, 2,)
v1 db 3, 4, ; comment
v2 db "z"
mov al, v2
ret

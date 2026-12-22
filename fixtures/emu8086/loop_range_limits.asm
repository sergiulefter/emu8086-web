org 100h
loop a
db 127 dup(90h)
a: nop
db 125 dup(90h)
loop a
loop c
db 128 dup(90h)
c: ret
